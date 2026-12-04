"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { formatPrice, startingPrice, type ShopProduct } from "@/lib/store/shop-catalog";
import { categoryPath, type ShopCategory } from "@/lib/store/shop-categories";
import ProductActions from "./ProductActions";
import ProductGallery from "./ProductGallery";
import styles from "./ProductDetail.module.css";

function sizeLabel(size: string) {
  const match = size.match(/^(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)\s*ft$/i);
  if (!match) return size;
  return `${size} · ${Math.round(+match[1] * 30.48)} × ${Math.round(+match[2] * 30.48)} cm`;
}

export default function ProductDetail({ product, tags }: { product: ShopProduct; tags: ShopCategory[] }) {
  const [selection, setSelection] = useState("");
  const variants = product.variants ?? [];
  const variant = variants.find((item) => item.sku === selection);
  const starting = startingPrice(product);
  const price = variant ? variant.pricePaise : starting.price;
  const nextPiece = new URLSearchParams({ piece: product.name, ref: variant?.sku ?? product.sku });
  const details = [
    ["Construction", product.weave],
    ["Material", product.materials?.join(" / ")],
    ["Shape", product.shapes?.join(", ")],
    ["Dimensions", variant ? sizeLabel(variant.size) : variants.length ? null : product.sizes?.map(sizeLabel).join("; ")],
    ["Reference", variant?.sku ?? product.sku],
  ].filter(([, value]) => value);
  const galleryProduct = variant?.imageUrl && variant.imageId && !product.images?.some((image) => image.id === variant.imageId)
    ? { ...product, images: [{ id: variant.imageId, url: variant.imageUrl, alt: variant.imageAlt ?? product.name }, ...product.images ?? []] }
    : product;
  return <div className={styles.detailGrid}>
    <ProductGallery key={variant?.imageId ?? product.sku} product={galleryProduct} imageId={variant?.imageId} priority />
    <section className={styles.detail}>
      {product.preview && <p className={styles.preview}>Catalogue preview · Details under review</p>}
      <h1>{product.name}</h1>
      <p className={styles.craft}>{[product.weave, product.materials?.join(" / ")].filter(Boolean).join(" · ")}</p>
      {product.description && <p className={styles.description}>{product.description}</p>}
      {!product.preview && <p className={styles.productPrice}>{!variant && starting.from && "From "}{formatPrice(price)}</p>}
      {variants.length > 0 && <fieldset className={styles.sizes}><legend>Choose your size</legend>
        {variants.map((item) => <label key={item.sku}><input type="radio" name="rug-size" value={item.sku} checked={selection === item.sku} onChange={() => setSelection(item.sku)} /><span>{sizeLabel(item.size)}</span>{item.stock < 1 && <small>Enquire</small>}</label>)}
      </fieldset>}
      {!product.preview && (variants.length && !variant ? <p className={styles.imageNote}>Choose a size to check availability and enquire.</p> : <ProductActions key={variant?.sku ?? product.sku} sku={variant?.sku ?? product.sku} wishlistSku={product.sku} name={product.name} stock={variant?.stock ?? product.stock} />)}
      <div className={styles.textLinks}>
        {!product.preview && <Link href={`/bespoke?${nextPiece}`}>Request custom size <ArrowUpRight size={14} /></Link>}
        <Link href="/buying-guide">Sizing, care and ordering <ArrowUpRight size={14} /></Link>
      </div>
      <dl className={styles.facts}>{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {tags.length > 0 && <nav className={styles.tags} aria-label="Explore related categories">{tags.map((tag) => <Link href={categoryPath(tag)} key={tag.slug} prefetch={false}>{tag.title}</Link>)}</nav>}
    </section>
  </div>;
}
