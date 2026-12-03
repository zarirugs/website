"use client";

import { useEffect, useRef } from "react";
import { mediaSrcSet, mediaWidth, previewMedia } from "@/lib/store/media";
import styles from "./HeroBackground.module.css";
import type { SiteMedia } from "@/lib/server/site-media";

const defaultHero: Pick<SiteMedia, "id" | "imageUrl" | "backgroundColor" | "mediaKind"> = {
  id: "media-default-hero-video",
  imageUrl: "/api/media/media-default-hero-video",
  backgroundColor: "#171717",
  mediaKind: "video",
};

export default function HeroBackground({ media = defaultHero, saveData }: { media?: SiteMedia | typeof defaultHero; saveData: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const videoUrl = media.mediaKind === "video" ? media.imageUrl : null;
  const image = media.mediaKind === "image" ? media.imageUrl : null;
  const poster = media.id === defaultHero.id ? previewMedia(mediaWidth("/api/media/media-default-hero", 1080)) : undefined;

  useEffect(() => {
    const player = video.current;
    if (!player || !videoUrl || saveData) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const update = () => {
      if (preference.matches || connection?.saveData) player.pause();
      else void player.play().catch(() => { /* Keep the available still frame if autoplay is blocked. */ });
    };
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, [videoUrl, saveData]);

  const srcSet = image ? mediaSrcSet(image) : undefined;
  return (
    <>
      <div className={styles.media} style={{ backgroundColor: media.backgroundColor ?? "#171717" }} aria-hidden="true">
        {videoUrl && (
          <video
            key={videoUrl}
            ref={video}
            className={styles.video}
            src={saveData ? undefined : previewMedia(videoUrl)}
            loop
            muted
            playsInline
            poster={poster}
            preload={saveData ? "none" : "metadata"}
            tabIndex={-1}
          />
        )}
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewMedia(mediaWidth(image, 1920))}
            srcSet={srcSet?.split(", ").map(previewMedia).join(", ")}
            sizes={srcSet ? "100vw" : undefined}
            alt=""
            className={styles.image}
            fetchPriority="high"
            decoding="async"
          />
        )}
      </div>

      <div className="absolute inset-0 bg-black/35" />

      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
    </>
  );
}
