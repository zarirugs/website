import { readFile } from "node:fs/promises";
import { cache } from "react";
import type { CatalogData } from "@/lib/store/catalog";

export const getShopPreview = cache(async (): Promise<CatalogData | null> => {
  const filename = process.env.ZARI_SHOP_PREVIEW_FILE;
  if (process.env.NODE_ENV !== "development" || !filename) return null;
  const result = JSON.parse(await readFile(filename, "utf8")) as CatalogData;
  return { collections: [], editorial: result.editorial, products: result.products.map((product) => ({ ...product, preview: true, stock: 0, pricePaise: null, variants: [] })) };
});
