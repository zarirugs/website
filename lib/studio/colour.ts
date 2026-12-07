export type Triple = readonly [number, number, number];

export function rgbToLab([red, green, blue]: Triple): Triple {
  const linear = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = [linear(red), linear(green), linear(blue)];
  const transform = (v: number) => v > 216 / 24389 ? Math.cbrt(v) : ((24389 / 27) * v + 16) / 116;
  const x = transform((r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047);
  const y = transform(r * 0.2126729 + g * 0.7151522 + b * 0.072175);
  const z = transform((r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function hexToLab(hex: string): Triple {
  return rgbToLab([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]);
}

export function deltaE(a: Triple, b: Triple) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export const chroma = (lab: Triple) => Math.hypot(lab[1], lab[2]);

export function hueDistance(a: Triple, b: Triple) {
  const degrees = Math.abs(Math.atan2(a[2], a[1]) - Math.atan2(b[2], b[1])) * 180 / Math.PI;
  return Math.min(degrees, 360 - degrees);
}

export function harmony(a: Triple, b: Triple) {
  const lightness = Math.abs(a[0] - b[0]);
  if (Math.min(chroma(a), chroma(b)) < 15) return lightness < 8 ? 0.68 : 0.88;
  const hue = hueDistance(a, b);
  if (hue < 42) return deltaE(a, b) < 7 ? 0.72 : 0.93;
  if (hue > 138) return 0.86 - Math.min(chroma(a), chroma(b), 65) / 350;
  return 0.55 - Math.min(chroma(a), chroma(b), 65) / 500;
}

// The caller supplies a small decoded RGB thumbnail. Crop to the subject where
// possible so the backdrop contributes fewer pixels than the product or furniture.
export function analysePixels(data: Uint8Array, width: number, height: number, region = [0.16, 0.16, 0.84, 0.84]) {
  const bins = new Map<number, { rgb: [number, number, number]; count: number }>();
  let light = 0;
  let square = 0;
  let total = 0;
  for (let y = Math.floor(region[1] * height); y < Math.ceil(region[3] * height); y++) {
    for (let x = Math.floor(region[0] * width); x < Math.ceil(region[2] * width); x++) {
      const i = (y * width + x) * 3;
      const rgb: [number, number, number] = [data[i], data[i + 1], data[i + 2]];
      const key = ((rgb[0] >> 5) << 6) + ((rgb[1] >> 5) << 3) + (rgb[2] >> 5);
      const bin = bins.get(key) ?? { rgb: [0, 0, 0], count: 0 };
      for (let c = 0; c < 3; c++) bin.rgb[c] += rgb[c];
      bin.count++;
      bins.set(key, bin);
      const l = rgbToLab(rgb)[0];
      light += l;
      square += l * l;
      total++;
    }
  }
  const palette: { hex: string; lab: Triple; count: number }[] = [];
  for (const bin of [...bins.values()].sort((a, b) => b.count - a.count)) {
    if (palette.length >= 4 || bin.count / total < 0.045) break;
    const rgb = bin.rgb.map((v) => Math.round(v / bin.count)) as [number, number, number];
    const lab = rgbToLab(rgb);
    const cluster = palette.find((colour) => deltaE(colour.lab, lab) < 17);
    if (cluster) cluster.count += bin.count;
    else palette.push({ hex: "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join(""), lab, count: bin.count });
  }
  const mean = light / Math.max(1, total);
  const undertone = palette.reduce((sum, p) => sum + p.lab[2] * p.count / Math.max(1, total), 0);
  return { palette: palette.sort((a, b) => b.count - a.count).map((p) => p.hex), brightness: mean,
    contrast: Math.sqrt(Math.max(0, square / Math.max(1, total) - mean ** 2)),
    temperature: undertone > 5 ? "warm" as const : undertone < -5 ? "cool" as const : "neutral" as const };
}
