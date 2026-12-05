"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";

import Container from "@/components/layout/Container";
import Section from "@/components/layout/Section";
import { FadeIn } from "@/components/motion";
import { collectionPhotography, collections, type Collection } from "@/lib/data/collections";
import styles from "./Shop.module.css";
import { useCatalog } from "@/lib/store/use-catalog";
import { mediaWidth, mediaSrcSet, previewMedia } from "@/lib/store/media";

type ShopProps = {
  headingAs?: "h1" | "h2";
  headingLink?: boolean;
};

type VisualAsset = Pick<Collection, "image" | "backgroundColor" | "imageFit" | "slug"> & {
  categorySlug?: string;
  previewPosition?: "lead" | "detail-one" | "detail-two" | "detail-three" | "detail-four";
};

function CollectionVisual({ collection, className }: { collection: VisualAsset; className: string }) {
  const [failed, setFailed] = useState(false);
  const imageReady = Boolean(collection.image) && !failed;

  return (
    <div
      className={`${styles.collectionVisual} ${className}`}
      aria-hidden="true"
      style={{ backgroundColor: collection.backgroundColor ?? undefined }}
      data-fit={collection.imageFit ?? "contain"}
      data-collection={collection.categorySlug ?? collection.slug ?? "default"}
      data-preview={collection.previewPosition}
      data-fallback={!imageReady}
    >
      <span className={styles.collectionTexture} />
      {imageReady && collection.image ? (
        // The catalog accepts administrator-provided remote image URLs, so Next's fixed image host allowlist is intentionally bypassed here.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          src={previewMedia(mediaWidth(collection.image, 1200))}
          srcSet={mediaSrcSet(collection.image)?.split(", ").map((entry) => previewMedia(entry)).join(", ")} sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" loading="lazy" decoding="async"
          className={styles.collectionVisualImage}
          data-fit={collection.imageFit ?? "contain"}
          onError={() => setFailed(true)}
        />
      ) : null}
    </div>
  );
}

function ShopCard({ collection, destination }: { collection: Collection; destination: string }) {

  return (
    <article className={styles.card} data-shop-card>
      <Link
        href={destination}
        aria-label={`Shop ${collection.title}`}
        className={styles.cardLink}
      >
        <div className={styles.visual}>
          <CollectionVisual collection={collection} className={styles.image} />
          <span className={styles.imageAction} aria-hidden="true">
            <ArrowUpRight size={18} strokeWidth={1.35} />
          </span>
        </div>
        <div className={styles.cardCopy}>
          <div>
            <p className={styles.cardEyebrow}>Collection</p>
            <h3 className={styles.name}>{collection.title}</h3>
          </div>
          <p className={styles.subtitle}>{collection.subtitle}</p>
        </div>
      </Link>
    </article>
  );
}

function CollectionGallery({ headingAs: Heading = "h2", headingLink = false }: ShopProps) {
  const { collections: catalog } = useCatalog();
  const cards = [
    { slug: "heritage", title: "Hand Knotted", subtitle: "Pattern and depth, built knot by knot.", destination: "/shop/craftsmanship/hand-knotted" },
    { slug: "contemporary", title: "Hand Tufted", subtitle: "Sculptural forms and expressive surfaces.", destination: "/shop/craftsmanship/hand-tufted", image: collectionPhotography.handTufted },
    { slug: "bespoke", title: "Bespoke", subtitle: "A commission shaped around your space.", destination: "/bespoke" },
  ];

  return (
    <Section id="shop" className={styles.section}>
      <Container className={styles.shopContainer}>
        <FadeIn>
          <header className={styles.header}>
            <div className={styles.headingGroup}>
              <p className={styles.eyebrow}>The collections</p>
              <Heading className={styles.title}>Made to live with you.</Heading>
            </div>
            <div className={styles.intro}>
              <p>
                From quiet contemporary forms to storied motifs, discover rugs
                shaped by hand, material and time.
              </p>
              {headingLink && (
                <Link href="/shop" className={styles.titleLink} aria-label="View all rugs">
                  View all rugs <ArrowUpRight size={16} strokeWidth={1.4} />
                </Link>
              )}
            </div>
          </header>
        </FadeIn>
        <FadeIn>
          <div className={styles.gallery}>
            {cards.map(({ slug, title, subtitle, destination, image }) => {
              const visual = catalog.find((item) => item.slug === slug) ?? collections.find((item) => item.slug === slug);
              return visual && <ShopCard key={slug} collection={{ ...visual, title, subtitle, image: image ?? visual.image }} destination={destination} />;
            })}
          </div>
        </FadeIn>
      </Container>
    </Section>
  );
}

export default function Shop(props: ShopProps) {
  return <CollectionGallery {...props} />;
}
