import type { Collection } from "@/lib/data/collections";
import type { ShopProduct } from "./shop-catalog";
export type CatalogData = { collections: Collection[]; products: ShopProduct[]; editorial?: { url: string; alt: string; title: string; sku: string } };
export function productPath(sku: string) { return `/rugs/${encodeURIComponent(sku.toLowerCase())}`; }
