import { mediaSrcSet, mediaWidth, previewMedia } from "@/lib/store/media";
import type { SiteMedia } from "@/lib/server/site-media";
import styles from "./AtelierImage.module.css";

export default function AtelierImage({ media }: { media?: SiteMedia }) {
  const image = media ? media.imageUrl : "/api/media/media-default-atelier";
  const srcSet = image ? mediaSrcSet(image) : undefined;
  return (
    <section className={styles.section} aria-label="The ZARI atelier" style={{ backgroundColor: media?.backgroundColor ?? undefined }}>
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={styles.image}
          src={previewMedia(mediaWidth(image, 1200))}
          srcSet={srcSet?.split(", ").map(previewMedia).join(", ")}
          sizes={srcSet ? "100vw" : undefined}
          alt={media?.alt ?? "Artisans weaving by hand at a loom"}
          loading="lazy"
          decoding="async"
        />
      )}
    </section>
  );
}
