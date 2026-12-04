export const mediaWidths = [320, 480, 640, 750, 828, 1080, 1200, 1920];

function staticRug(src: string) {
  const match = src.match(/^(\/(shop-review|images\/shop\/rugs)\/[a-z0-9-]+)-(\d{3,4})\.webp$/);
  if (!match) return null;
  const master = Number(match[3]);
  const derivatives = match[2] === "shop-review" ? [320, 384, 480, 640, 960, 1440, 1920] : [320, 640, 960];
  return { stem: match[1], widths: [...derivatives.filter((width) => width < master), master] };
}

export function mediaWidth(src: string, width: number) {
  const rug = staticRug(src);
  if (rug) {
    const selected = rug.widths.find((candidate) => candidate >= width) ?? rug.widths.at(-1);
    return `${rug.stem}-${selected}.webp`;
  }
  if (!/^\/api\/media\/[\w-]+(?:\?|$)/.test(src)) return src;
  const url = new URL(src, "https://zarirugs.com");
  url.searchParams.set("w", String(width));
  return url.pathname + url.search;
}

export function mediaSrcSet(src: string) {
  const rug = staticRug(src);
  if (rug) return rug.widths.map((width) => `${rug.stem}-${width}.webp ${width}w`).join(", ");
  return mediaWidth(src, mediaWidths[0]) === src ? undefined : mediaWidths.map((width) => `${mediaWidth(src, width)} ${width}w`).join(", ");
}

export function previewMedia(src: string) {
  return process.env.NODE_ENV === "development" && src.startsWith("/api/media/media-default-") ? `https://zarirugs.com${src}` : src;
}
