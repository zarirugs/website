import type { Metadata } from "next";
import { getCatalog } from "@/lib/server/catalog";
import { getShopPreview } from "@/lib/server/shop-preview";
import ShopPageView from "./ShopPageView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "The Rug Collection",
  description: "Explore ZARI rugs by craftsmanship, design, material and room.",
  alternates: { canonical: "/shop" },
};

export default async function ShopPage() {
  const preview = await getShopPreview();
  return <ShopPageView catalog={preview ?? await getCatalog().catch(() => null)} preview={Boolean(preview)} />;
}
