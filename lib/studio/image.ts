export const preprocessingVersion = "jpeg-1";
export const maxUploadBytes = 700_000;
const maxOriginalBytes = 15_000_000;
export const resolutions = [384, 512, 768, 1024] as const;
const isStart = (bytes: Uint8Array) => bytes[0] === 255 && bytes[1] === 216;
const sof = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf];
const ascii = (data: Uint8Array, start: number, length: number) => String.fromCharCode(...data.subarray(start, start + length));

function jpegHeader(bytes: Uint8Array, dimensionsOnly = false) {
  if (!isStart(bytes)) return null;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  const privateSegments: [number, number][] = [];
  for (let offset = 2, count = 0; offset + 4 <= bytes.length && count < 128; count++) {
    if (bytes[offset] !== 255) return null;
    const start = offset;
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length) return null;
    const length = data.getUint16(offset);
    const end = offset + length;
    if (length < 2 || end > bytes.length) return null;
    if (sof.includes(marker)) {
      if (length < 11) return null;
      height = data.getUint16(offset + 3);
      width = data.getUint16(offset + 5);
      if (dimensionsOnly) return { width, height, privateSegments };
      if (marker !== 0xc0 || bytes[offset + 2] !== 8 || ![1, 3].includes(bytes[offset + 7])) return null;
    }
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) privateSegments.push([start, end]);
    if (marker === 0xda) return width && height ? { width, height, privateSegments, scanStart: end } : null;
    offset = end;
  }
  return null;
}

export function normaliseJpeg(bytes: Uint8Array, maxEdge: number) {
  if (bytes.length > maxUploadBytes) return null;
  const dimensions = jpegHeader(bytes);
  if (!dimensions?.scanStart || Math.min(dimensions.width, dimensions.height) < 32 ||
      Math.max(dimensions.width, dimensions.height) > maxEdge ||
      bytes.at(-2) !== 255 || bytes.at(-1) !== 217 || dimensions.scanStart >= bytes.length - 2) return null;

  // Browser exports are baseline single-scan JPEGs. Reject extra scans, embedded
  // application markers or trailing payloads, then discard header metadata.
  for (let i = dimensions.scanStart; i < bytes.length - 2; i++) {
    if (bytes[i] !== 255) continue;
    const marker = bytes[++i];
    if (marker !== 0 && (marker < 0xd0 || marker > 0xd7)) return null;
  }
  const cleaned = new Uint8Array(bytes.length - dimensions.privateSegments.reduce((sum, [start, end]) => sum + end - start, 0));
  let read = 0;
  let written = 0;
  for (const [start, end] of dimensions.privateSegments) {
    cleaned.set(bytes.subarray(read, start), written);
    written += start - read;
    read = end;
  }
  cleaned.set(bytes.subarray(read), written);
  return cleaned;
}

export async function readLimited(request: Request, max: number) {
  if (Number(request.headers.get("content-length")) > max || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

function originalDimensions(bytes: Uint8Array) {
  if (bytes.length < 30) return null;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (isStart(bytes)) return jpegHeader(bytes, true);
  if (data.getUint32(0) === 0x89504e47 && ascii(bytes, 12, 4) === "IHDR") {
    return { width: data.getUint32(16), height: data.getUint32(20) };
  }
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") return null;
  switch (ascii(bytes, 12, 4)) {
    case "VP8X": return { width: 1 + (data.getUint32(24, true) & 0xffffff), height: 1 + (data.getUint32(26, true) >>> 8) };
    case "VP8 ": return { width: data.getUint16(26, true) & 0x3fff, height: data.getUint16(28, true) & 0x3fff };
    case "VP8L": {
      const dimensions = data.getUint32(21, true);
      return { width: 1 + (dimensions & 0x3fff), height: 1 + ((dimensions >>> 14) & 0x3fff) };
    }
    default: return null;
  }
}

export async function preparePhoto(file: File, maxEdge: number) {
  if (file.size > maxOriginalBytes) throw new Error("Choose a photo under 15 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const dimensions = originalDimensions(bytes);
  if (!dimensions) throw new Error("Choose a JPEG, PNG or WebP room photo.");
  if (Math.min(dimensions.width, dimensions.height) < 64 ||
      Math.max(dimensions.width, dimensions.height) > 9000 || dimensions.width * dimensions.height > 40_000_000) {
    throw new Error("Choose a photo at least 64 pixels wide and tall, up to 40 megapixels.");
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) throw new Error("This photo couldn’t be opened. Try a different image.");
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    if (Math.min(canvas.width, canvas.height) < 32) throw new Error("Choose a wider view of the room.");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser couldn’t prepare the photo.");
    context.fillStyle = "#f7f4ef";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.83));
    if (!jpeg || jpeg.type !== "image/jpeg" || jpeg.size > maxUploadBytes) throw new Error("This photo couldn’t be prepared. Try a smaller image.");
    return jpeg;
  } finally { bitmap.close(); }
}
