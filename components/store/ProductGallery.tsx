"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn } from "lucide-react";
import type { ShopProduct } from "@/lib/store/shop-catalog";
import { mediaWidth } from "@/lib/store/media";
import RugImage from "./RugImage";
import styles from "./ProductDetail.module.css";

export default function ProductGallery({ product, priority = false, imageId }: { product: ShopProduct; priority?: boolean; imageId?: string }) {
  const photos = product.images?.length ? product.images : product.image ? [{ id: product.sku, url: product.image, alt: product.imageSource === "editorial" ? "Collection photograph" : product.name }] : [];
  const initialIndex = Math.max(0, photos.findIndex((image) => image.id === imageId));
  const [index, setIndex] = useState(initialIndex);
  const zoom = useRef<HTMLDialogElement>(null);
  const zoomTrigger = useRef<HTMLButtonElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const photo = photos[index];
  function move(direction: number) { setIndex((current) => (current + direction + photos.length) % photos.length); }

  return <div className={styles.gallery} onKeyDown={(event) => {
    if (photos.length < 2 || (event.key !== "ArrowRight" && event.key !== "ArrowLeft")) return;
    event.preventDefault();
    move(event.key === "ArrowRight" ? 1 : -1);
  }}>
    <div className={styles.mainPhoto} data-editorial={product.imageSource === "editorial"}
      onTouchStart={(event) => { const touch = event.touches[0]; touchStart.current = { x: touch.clientX, y: touch.clientY }; }}
      onTouchEnd={(event) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start || photos.length < 2) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - start.x;
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(touch.clientY - start.y) * 1.4) move(dx < 0 ? 1 : -1);
      }}>
      <RugImage key={photo?.url ?? "none"} src={photo?.url ?? ""} alt={photo?.alt || product.name} eager priority={priority && index === initialIndex} fit={product.imageSource === "editorial" ? "cover" : "contain"} sizes="(max-width: 1023px) 92vw, 53vw" />
      {photo && product.imageSource !== "editorial" && <button type="button" aria-label="Zoom product photograph" ref={zoomTrigger} className={styles.zoomButton} onClick={() => zoom.current?.showModal()}><ZoomIn size={20} strokeWidth={1.4} /></button>}
    </div>
    {product.imageSource === "editorial" && <p className={styles.imageNote}>Collection photograph</p>}
    {photos.length > 1 && <div className={styles.galleryBar}>
      <div className={styles.thumbnails}>{photos.map((image, position) =>
        <button type="button" key={image.id} aria-label={`View photograph ${position + 1}`} aria-pressed={index === position} onClick={() => setIndex(position)}><RugImage src={image.url} alt="" sizes="64px" /></button>
      )}</div>
      <div className={styles.galleryControls}><button type="button" aria-label="Previous photograph" onClick={() => move(-1)}><ChevronLeft size={19} /></button><span aria-live="polite">{index + 1} / {photos.length}</span><button type="button" aria-label="Next photograph" onClick={() => move(1)}><ChevronRight size={19} /></button></div>
    </div>}
    {photo && <dialog ref={zoom} className={styles.zoomDialog} onClose={() => zoomTrigger.current?.focus()} aria-label={`Large photograph of ${product.name}`} onClick={(event) => { if (event.target === event.currentTarget) zoom.current?.close(); }}>
      <div>
        <button type="button" autoFocus aria-label="Close photograph" onClick={() => zoom.current?.close()}><X size={24} /></button>
        <a href={mediaWidth(photo.url, 1920)} target="_blank" rel="noreferrer" aria-label="Open the photograph at full size">
          <RugImage key={photo.url} src={photo.url} alt={photo.alt || product.name} sizes="95vw" />
        </a>
      </div>
    </dialog>}
  </div>;
}
