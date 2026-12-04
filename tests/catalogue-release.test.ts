// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { mediaSrcSet, mediaWidth } from "@/lib/store/media";
import { storefrontDatabase } from "./helpers/storefront-database";

it("publishes the 15 approved enquiry listings with all 46 photographs and responsive variants", () => {
  const db = storefrontDatabase();
  try {
    db.exec(readFileSync(new URL("../db/catalogue-releases/0001_publish_december_rugs.sql", import.meta.url), "utf8"));
    const rugs = db.prepare(`SELECT inventory_items.sku, stock, price_paise, is_visible, sizes, featured_ranks
      FROM inventory_items JOIN product_catalog USING (sku) JOIN product_attributes USING (sku) JOIN shop_product_details USING (sku)
      WHERE sku GLOB 'ZR-[0-9][0-9][0-9]'`).all();
    expect(rugs).toHaveLength(15);
    expect(new Set(rugs.map(({ featured_ranks }) => JSON.parse(String(featured_ranks)).all)).size).toBe(15);
    for (const rug of rugs) {
      expect(rug).toMatchObject({ stock: 0, price_paise: null, is_visible: 1, sizes: "[]" });
    }

    const photos = db.prepare(`SELECT sku, image_url, sort_order FROM product_images
      JOIN media_assets ON media_assets.id = product_images.media_asset_id WHERE sku GLOB 'ZR-[0-9][0-9][0-9]'`).all();
    expect(photos).toHaveLength(46);
    expect(photos.filter(({ sort_order, image_url }) => sort_order === 0 && String(image_url).includes("-full-"))).toHaveLength(15);
    for (const { image_url } of photos) {
      const master = String(image_url);
      expect(mediaWidth(master, 1920)).toBe(master);
      for (const candidate of mediaSrcSet(master)!.split(", ")) {
        expect(existsSync(resolve("public" + candidate.split(" ")[0]))).toBe(true);
      }
    }
    expect(db.prepare("SELECT COUNT(*) AS count FROM product_catalog WHERE sku GLOB 'ZAR-*'").get()).toEqual({ count: 3 });
  } finally {
    db.close();
  }
});
