import { site } from "@/lib/data/site";
import { productPath } from "./catalog";
import type { ShopProduct } from "./shop-catalog";
export function jsonLd(value: unknown) { return JSON.stringify(value).replace(/</g, "\\u003c"); }
export function productSchema(product: ShopProduct) {
  const url = site.url + productPath(product.sku);
  const choices = product.variants?.length ? product.variants : [product];
  const offers = choices.flatMap(({ sku, stock, pricePaise }) => pricePaise === null ? [] : [{
    "@type": "Offer", sku, priceCurrency: "INR", price: pricePaise / 100,
    availability: stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    url,
  }]);
  return {
    "@context": "https://schema.org", "@type": "Product", name: product.name, sku: product.sku,
    url, description: product.description || undefined,
    image: product.imageSource === "editorial" ? undefined : [...new Set([product.image, ...(product.images ?? []).map((image) => image.url)])].filter(Boolean).map((image) => new URL(image, site.url).href),
    brand: { "@type": "Brand", name: site.name },
    material: product.materials?.length ? product.materials.join(", ") : undefined,
    ...(offers.length ? { offers: offers.length === 1 ? offers[0] : offers } : {}),
  };
}
