import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getCatalog } from "@/lib/server/catalog";
import { getShopPreview } from "@/lib/server/shop-preview";
import { productPath } from "@/lib/store/catalog";
import { categoryMatches, categoryPath, shopRugs, visibleCategories } from "@/lib/store/shop-categories";
import { jsonLd, productSchema } from "@/lib/store/seo";
import { site } from "@/lib/data/site";
import { Navbar } from "@/components/navigation";
import { Footer } from "@/components/sections";
import ProductDetail from "@/components/store/ProductDetail";
import ProductView from "@/components/store/ProductView";
import RugImage from "@/components/store/RugImage";
import styles from "@/components/store/ProductDetail.module.css";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ sku: string }>; searchParams: Promise<{ from?: string }> };

async function resolveRug(sku: string) {
  const preview = await getShopPreview();
  const catalog = preview ?? await getCatalog();
  return { catalog, product: catalog.products.find((item) => item.sku.toLowerCase() === sku.toLowerCase()) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { product } = await resolveRug((await params).sku);
  if (!product) return { title: "Rug not found", robots: { index: false } };
  return {
    title: product.name,
    description: product.description || `Explore ${product.name} from ZARI.`,
    alternates: { canonical: productPath(product.parentSku ?? product.sku) },
    ...(product.preview ? { robots: { index: false, follow: false } } : {}),
    openGraph: { title: product.name, url: productPath(product.sku), images: product.image && product.imageSource === "product" ? [{ url: product.image, alt: product.name }] : [] },
  };
}

export default async function RugPage({ params, searchParams }: Props) {
  const [{ sku }, { from }] = await Promise.all([params, searchParams]);
  const { catalog, product } = await resolveRug(sku);
  if (!product) notFound();
  if (product.parentSku) permanentRedirect(productPath(product.parentSku));
  if (product.categorySlug === "bespoke") permanentRedirect("/bespoke");
  const path = productPath(product.sku);
  if (sku !== sku.toLowerCase()) permanentRedirect(path);
  const categories = visibleCategories(catalog.products);
  const tags = categories.filter((category) => categoryMatches(product, category));
  const context = tags.find((category) => categoryPath(category) === from);
  const related = shopRugs(catalog.products)
    .filter((item) => item.sku !== product.sku && item.imageSource === "product")
    .map((item) => ({ item, score: tags.filter((tag) => tag.group !== "space" && categoryMatches(item, tag)).length }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  const breadcrumb = [
    { name: "Shop", item: site.url + "/shop" },
    ...(context ? [{ name: context.title, item: site.url + categoryPath(context) }] : []),
    { name: product.name, item: site.url + path },
  ].map((entry, index) => ({ "@type": "ListItem", position: index + 1, ...entry }));

  return <><Navbar surface="solid" shopCategories={categories} /><main id="main-content" className={styles.page}>
    {!product.preview && <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(productSchema(product)) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: breadcrumb }) }} />
      <ProductView sku={product.sku} />
    </>}
    <nav aria-label="Breadcrumb" className={styles.breadcrumbs}><Link href="/shop">All Rugs</Link><span aria-hidden="true">/</span>{context && <><Link href={categoryPath(context)}>{context.title}</Link><span aria-hidden="true">/</span></>}<span aria-current="page">{product.name}</span></nav>
    <ProductDetail product={product} tags={tags} />
    {related.length > 0 && <section className={styles.related}><h2>Related pieces</h2><div className={styles.relatedGrid}>
      {related.map(({ item }) => <Link href={productPath(item.sku)} prefetch={false} key={item.sku}><div><RugImage src={item.image} alt={item.name} fit="contain" sizes="(max-width: 767px) 45vw, 25vw" /></div><span>{item.name}</span></Link>)}
    </div></section>}
  </main><Footer /></>;
}
