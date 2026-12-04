"use client";
import { useEffect, useRef, useState } from "react";
import { site } from "@/lib/data/site";
import { mediaWidth, mediaSrcSet } from "@/lib/store/media";
export default function RugImage({ src, alt, eager = false, priority = false, fit = "cover", sizes = "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" }: { src: string; alt: string; eager?: boolean; priority?: boolean; fit?: "cover" | "contain"; sizes?: string }) {
  const [failedSrc, setFailedSrc] = useState("");
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    // An eager image can fail before the client event handler is attached.
    const frame = requestAnimationFrame(() => {
      if (image.current?.complete && image.current.naturalWidth === 0) setFailedSrc(src);
    });
    return () => cancelAnimationFrame(frame);
  }, [src]);
  const prefix = process.env.NODE_ENV === "development" && src.startsWith("/api/media/media-default-") ? site.url : "";
  if (!src || failedSrc === src) return <div role="img" aria-label={alt} className="grid h-full min-h-48 w-full place-items-center bg-neutral-100 text-xs text-neutral-500">Photograph coming soon</div>;
  const reviewed = src.match(/^(\/shop-review\/[a-z0-9-]+)-(\d+)\.webp$/);
  const reviewWidth = reviewed ? Number(reviewed[2]) : 0;
  const srcSet = reviewed
    ? [...new Set([320, 384, 480, 640, 960, 1440, 1920].filter((width) => width < reviewWidth).concat(reviewWidth))].map((width) => `${reviewed[1]}-${width}.webp ${width}w`).join(", ")
    : mediaSrcSet(src);
  // Administrator-managed external images remain supported without an arbitrary host allowlist.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={image} src={prefix + mediaWidth(src, 1200)} srcSet={srcSet?.split(", ").map((entry) => prefix + entry).join(", ")} sizes={srcSet ? sizes : undefined} alt={alt} loading={eager || priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} decoding="async" width={1200} height={1200} style={{ objectFit: fit, width: "100%", height: "100%" }} onError={() => setFailedSrc(src)} />;
}
