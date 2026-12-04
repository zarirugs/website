"use client";

import Link from "next/link";
import { ArrowRight, Heart, SlidersHorizontal, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import ShopCategoryNav from "@/components/navigation/ShopNavigation";
import { productPath } from "@/lib/store/catalog";
import { useCatalog } from "@/lib/store/use-catalog";
import { useWishlist } from "@/lib/store/use-wishlist";
import { emptyFilters, featuredProducts, formatPrice, productMatches, searchMatches, sortProducts, startingPrice } from "@/lib/store/shop-catalog";
import { categoryMatches, categoryPath, shopRugs, visibleCategories, type ShopCategory } from "@/lib/store/shop-categories";
import { filterKeys, getShopOptions, readShopFilters, readShopSort, shopFilterLabels, shopSortOptions, writeShopFilters } from "@/lib/store/shop-query";
import type { ShopFilters, ShopProduct } from "@/lib/store/shop-catalog";
import RugImage from "./RugImage";
import styles from "./ShopCatalogue.module.css";

const pageSize = 12;
const colours: Record<string, string> = { Ivory: "#f0eade", Beige: "#cbbb9b", Brown: "#785943", Blue: "#768c99", Green: "#7d8668", Red: "#9d5448", Grey: "#a19e97", Black: "#302c29", White: "#f9f8f4", Multicolor: "linear-gradient(135deg,#a05843,#d6bf8a,#7d8d93)" };

function ProductCard({ product, category, view, index, wishlist }: { product: ShopProduct; category?: ShopCategory; view: 2 | 3; index: number; wishlist: ReturnType<typeof useWishlist> }) {
  const [showDetail, setShowDetail] = useState(false);
  const { price, from } = startingPrice(product);
  const saved = wishlist.skus.includes(product.sku);
  const detail = product.images?.find((image) => image.url !== product.image);
  const sizes = view === 3 ? "(max-width: 767px) 40vw, (max-width: 1500px) 27vw, 355px" : "(max-width: 1500px) 39vw, 542px";
  const href = productPath(product.sku) + (category ? "?from=" + categoryPath(category) : "");
  const caption = product.imageSource === "editorial" ? "Collection enquiry" : [product.weave, product.materials?.join(" / ")].filter(Boolean).join(" · ");
  return <article className={styles.productCard}>
    <Link href={href} prefetch={false} onPointerEnter={(event) => { if (event.pointerType === "mouse") setShowDetail(true); }}>
      <div className={styles.cardImage}>
        <RugImage src={product.image} alt={product.imageSource === "editorial" ? "Collection photograph" : product.images?.find((image) => image.url === product.image)?.alt || product.name} fit={product.imageSource === "editorial" ? "cover" : "contain"} eager={index < 3} priority={index === 0} sizes={sizes} />
        {detail && showDetail && <div className={styles.detailImage} aria-hidden="true"><RugImage src={detail.url} alt="" fit="contain" eager sizes={sizes} /></div>}
      </div>
      <div className={styles.cardCopy}>
        <h2>{product.name}</h2>
        {caption && <p>{caption}</p>}
        {!product.preview && price !== null && <p className={styles.price}>{from && "From "}{formatPrice(price)}</p>}
      </div>
    </Link>
    {!product.preview && <button className={styles.wishlist} type="button" onClick={() => void wishlist.toggle(product.sku)} aria-label={`${saved ? "Remove from saved pieces" : "Save"}: ${product.name}`} aria-pressed={saved} disabled={!wishlist.ready || wishlist.pending.includes(product.sku)}><Heart size={18} strokeWidth={1.4} fill={saved ? "currentColor" : "none"} /></button>}
  </article>;
}

export default function ShopCatalogue({ category, preview = false, editorial }: { category?: ShopCategory; preview?: boolean; editorial?: { url: string; alt: string; title: string; sku: string } }) {
  const { collections, products, loading, error } = useCatalog();
  const wishlist = useWishlist();
  const searchParams = useSearchParams();
  const legacy = searchParams.get("category") || "";
  const legacyName = collections.find((collection) => collection.slug === legacy)?.title;
  const query = (searchParams.get("q") || "").trim().slice(0, 100);
  const sort = readShopSort(searchParams.get("sort"));
  const page = Math.max(1, Math.min(1000, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1));
  const [view, setView] = useState<2 | 3>(3);
  const drawer = useRef<HTMLDialogElement>(null);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const rugs = shopRugs(products);
  const categories = visibleCategories(rugs);
  const options = getShopOptions(rugs);
  const filters = readShopFilters(searchParams, options);
  const selectedCount = Object.values(filters).flat().length;
  const collection = rugs.filter((product) =>
    (!category || categoryMatches(product, category)) && (!legacy || product.categorySlug === legacy) && searchMatches(product, query)
  );
  const available = getShopOptions(collection);
  const visible = sortProducts(featuredProducts(collection.filter((product) => productMatches(product, filters)), category?.slug), sort);
  const displayed = visible.slice(0, page * pageSize);
  const hasSelection = Boolean(category || legacy || query || selectedCount || sort !== "featured");
  const title = category?.title ?? legacyName ?? (query ? "Search the collection" : "The Rug Collection");
  const intro = category?.intro ?? (query ? "" : "Made to live with you.");
  const path = category ? categoryPath(category) : "/shop";
  const hasPrice = rugs.some((product) => startingPrice(product).price !== null);

  function update(changes: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(window.location.search);
    changes(params);
    const next = params.toString();
    window.history.pushState(null, "", path + (next ? `?${next}` : ""));
  }

  function toggleFilter(key: keyof ShopFilters, value: string) {
    const current = filters[key];
    const updated = { ...filters, [key]: current.includes(value) ? current.filter((option) => option !== value) : [...current, value] };
    update((params) => { writeShopFilters(params, updated); params.delete("page"); });
  }

  function setSort(value: string) {
    update((params) => {
      if (value === "featured") params.delete("sort");
      else params.set("sort", value);
      params.delete("page");
    });
  }

  function setDrawer(open: boolean) {
    if (open) drawer.current?.showModal();
    else drawer.current?.close();
  }

  const categoryLabel = category?.title ?? legacyName ?? legacy;
  const remaining = new URLSearchParams(searchParams.toString());
  remaining.delete("category");
  remaining.delete("page");
  const categoryClearPath = remaining.size ? `/shop?${remaining}` : "/shop";
  const showEditorial = !category && !legacy && !query;
  return <div className={styles.shop}>
    {preview && <p className={styles.previewBanner}>Catalogue preview · Candidate photography and details are under review.</p>}
    <header className={styles.intro} data-editorial={showEditorial}>
      <div className={styles.introCopy}>
        {!showEditorial && <Link href="/shop" className={styles.back}>All Rugs</Link>}
        <h1>{title}</h1>
        {intro && <p>{intro}</p>}
        {showEditorial && <a href="#all-rugs" className={styles.introLink}>Explore the collection <ArrowRight size={15} /></a>}
        {query && <p>Results for “{query}”</p>}
      </div>
      {showEditorial && (editorial
        ? <Link href={productPath(editorial.sku)} prefetch={false} className={styles.heroPhoto}><RugImage src={editorial.url} alt={editorial.alt} priority sizes="(max-width: 599px) 43vw, 49vw" /><span>{editorial.title} <ArrowRight size={14} /></span></Link>
        : <div className={styles.heroPhoto}><RugImage src="/api/media/media-default-hero" alt="A rug in a ZARI interior" priority sizes="(max-width: 599px) 43vw, 49vw" /></div>)}
    </header>
    <ShopCategoryNav categories={categories} current={category} legacy={legacy} />
    <section id="all-rugs" className={styles.catalogue} aria-label="Rug gallery">
      <div className={styles.toolbar}>
        <button ref={filterTrigger} type="button" onClick={() => setDrawer(true)} aria-haspopup="dialog"><SlidersHorizontal size={17} strokeWidth={1.4} /> Filter &amp; Sort{selectedCount > 0 && ` (${selectedCount})`}</button>
        <p aria-live="polite">{loading ? "Loading rugs…" : error ? "Catalogue unavailable" : `${visible.length} ${visible.length === 1 ? "piece" : "pieces"}`}</p>
        <div className={styles.viewControls} aria-label="Gallery layout">
          {([2, 3] as const).map((layout) => <button type="button" key={layout} onClick={() => setView(layout)} aria-pressed={view === layout} aria-label={`${layout} columns`}><span data-columns={layout} aria-hidden="true">{Array.from({ length: layout }, (_, index) => <i key={index} />)}</span></button>)}
        </div>
      </div>
      {hasSelection && <div className={styles.activeFilters}>
        {categoryLabel && <Link href={categoryClearPath} aria-label={`Remove ${categoryLabel} category`}>{categoryLabel}<X size={12} /></Link>}
        {query && <button type="button" onClick={() => update((params) => { params.delete("q"); params.delete("page"); })} aria-label="Clear search">“{query}”<X size={12} /></button>}
        {filterKeys.flatMap((key) => filters[key].map((value) => <button type="button" key={`${key}-${value}`} onClick={() => toggleFilter(key, value)} aria-label={`Remove ${value} filter`}>{value}<X size={12} /></button>))}
        <Link className={styles.clearAll} href="/shop">Clear all</Link>
      </div>}
      {loading ? <p className={styles.empty} role="status">Loading the collection…</p> : error ? <div className={styles.empty} role="alert"><h2>The collection is temporarily unavailable</h2><button type="button" onClick={() => window.location.reload()}>Try again</button></div> : displayed.length > 0
        ? <><p className="sr-only" role="status">{wishlist.message}</p>{wishlist.message && <p className={styles.wishlistMessage} aria-hidden="true">{wishlist.message}</p>}
          <div className={styles.productGrid} data-view={view}>
            {displayed.map((product, index) => <ProductCard key={product.sku} product={product} category={category} view={view} index={index} wishlist={wishlist} />)}
          </div>
          {visible.length > pageSize && <div className={styles.pagination}><p>Showing {displayed.length} of {visible.length} pieces</p>{displayed.length < visible.length && <button type="button" onClick={() => update((params) => params.set("page", String(page + 1)))}>Load more</button>}</div>}
        </>
        : <div className={styles.empty}><h2>{hasSelection ? "No rugs match this selection" : "Explore the collection with our atelier"}</h2><p>{hasSelection ? "Try a different search or clear your selection." : "Tell us about the piece you’re looking for."}</p><div><Link href="/shop">All Rugs</Link><Link href="/bespoke">Ask the atelier</Link></div></div>}
    </section>
    <dialog ref={drawer} className={styles.filterDialog} onClose={() => filterTrigger.current?.focus()} onClick={(event) => { if (event.target === event.currentTarget) setDrawer(false); }} aria-labelledby="filter-heading">
      <div className={styles.filterPanel}>
        <header><h2 id="filter-heading">Filter &amp; Sort</h2><button type="button" onClick={() => setDrawer(false)} aria-label="Close filters" autoFocus><X size={22} strokeWidth={1.4} /></button></header>
        <div className={styles.filterBody}>
          <label className={styles.sort}>Sort by<select value={sort} onChange={(event) => setSort(event.target.value)}>{shopSortOptions.filter(([key]) => hasPrice || !key.startsWith("price")).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          {filterKeys.map((key) => {
            const choices = [...new Set([...available[key], ...filters[key]])].map((value) => ({ value, count: collection.filter((p) => productMatches(p, { ...filters, [key]: [value] })).length })).filter(({ value, count }) => count > 0 || filters[key].includes(value));
            if (!choices.length || (key === "price" && !hasPrice && !filters.price.length)) return null;
            return <details className={styles.filterGroup} key={key}>
              <summary>{shopFilterLabels[key]}{filters[key].length > 0 && ` (${filters[key].length})`}</summary>
              {choices.map(({ value, count }) => <label key={value}><input type="checkbox" checked={filters[key].includes(value)} onChange={() => toggleFilter(key, value)} />{key === "color" && <span className={styles.swatch} style={{ background: colours[value] ?? "#ebebe8" }} />}<span>{value}</span><small>{count}</small></label>)}
            </details>;
          })}
        </div>
        <footer>
          <button type="button" onClick={() => update((params) => { writeShopFilters(params, emptyFilters); params.delete("page"); })}>Clear filters</button>
          <button type="button" onClick={() => setDrawer(false)}>View {visible.length} {visible.length === 1 ? "piece" : "pieces"}<ArrowRight size={16} /></button>
        </footer>
      </div>
    </dialog>
  </div>;
}
