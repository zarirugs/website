import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCatalog } from "@/lib/server/catalog";
import { getShopPreview } from "@/lib/server/shop-preview";
import { categoryMatches, categoryPath, findCategory, shopRugs, visibleCategories } from "@/lib/store/shop-categories";
import ShopPageView from "../../ShopPageView";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ group: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { group, slug } = await params;
  const category = findCategory(group, slug);
  if (!category) return { title: "Category unavailable", robots: { index: false } };
  const catalog = await getShopPreview() ?? await getCatalog().catch(() => null);
  const hasProducts = shopRugs(catalog?.products).some((product) => categoryMatches(product, category));
  return { title: category.title + " Rugs", description: category.intro, alternates: { canonical: categoryPath(category) }, ...(!hasProducts ? { robots: { index: false } } : {}) };
}

export default async function CategoryPage({ params }: Props) {
  const { group, slug } = await params;
  const category = findCategory(group, slug);
  if (!category) notFound();
  const preview = await getShopPreview();
  const catalog = preview ?? await getCatalog().catch(() => null);
  if (!visibleCategories(catalog?.products).includes(category)) notFound();
  return <ShopPageView catalog={catalog} category={category} preview={Boolean(preview)} />;
}
