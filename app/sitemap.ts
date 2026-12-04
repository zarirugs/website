import type { MetadataRoute } from "next";
import { getCatalog } from "@/lib/server/catalog";
import { productPath } from "@/lib/store/catalog";
import { categoryMatches, categoryPath, shopRugs, visibleCategories } from "@/lib/store/shop-categories";
import { site } from "@/lib/data/site";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const catalog = await getCatalog();
  const rugs = shopRugs(catalog.products);
  const categories = visibleCategories(rugs).filter((category) => rugs.some((rug) => categoryMatches(rug, category)));
  return ["/", "/shop", "/bespoke", "/buying-guide", "/privacy", ...categories.map(categoryPath), ...catalog.collections.map((item) => `/collections/${item.slug}`), ...catalog.products.filter((item) => !item.isVariant && item.categorySlug !== "bespoke").map((item) => productPath(item.sku))].map((path) => ({ url: site.url + path }));
}
