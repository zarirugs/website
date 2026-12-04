import { emptyFilters, facetValues, type ShopFilters, type ShopProduct, type ShopSort } from "./shop-catalog";
import { shopSlug } from "./shop-categories";

export const shopFilterLabels = {
  weave: "Construction",
  design: "Design",
  material: "Material",
  space: "Space",
  color: "Colour",
  size: "Size",
  shape: "Shape",
  price: "Price",
  availability: "Availability",
} satisfies Record<keyof ShopFilters, string>;

export const shopSortOptions = [
  ["featured", "Curated"],
  ["newest", "Newest"],
  ["price-asc", "Price: low to high"],
  ["price-desc", "Price: high to low"],
] as const;

export const filterKeys = Object.keys(shopFilterLabels) as (keyof ShopFilters)[];
const paramKeys = { weave: "craft", design: "design", material: "material", space: "space", color: "colour", size: "size", shape: "shape", price: "price", availability: "availability" };

export function filterValueSlug(value: string) {
  return shopSlug(value.replace(/₹/g, "").replace(/,/g, ""));
}

export function getShopOptions(products: ShopProduct[]) {
  return Object.fromEntries(filterKeys.map((key) => [key, [...new Set(products.flatMap((item) => facetValues(item, key)))]])) as ShopFilters;
}

export function readShopFilters(params: Pick<URLSearchParams, "getAll">, options: ShopFilters): ShopFilters {
  return Object.fromEntries(filterKeys.map((key) => {
    const values = new Set(params.getAll(paramKeys[key]).flatMap((item) => item.split(",")));
    const recognised = options[key].filter((value) => values.delete(filterValueSlug(value)));
    // Keep unavailable selections as constraints so stale or shared links cannot silently widen a gallery.
    return [key, [...recognised, ...Array.from(values).filter((value) => /^[a-z0-9-]{1,80}$/.test(value)).map((value) => value.replace(/-/g, " "))]];
  })) as ShopFilters;
}

export function writeShopFilters(params: URLSearchParams, filters: ShopFilters = emptyFilters) {
  for (const key of filterKeys) {
    params.delete(paramKeys[key]);
    for (const value of filters[key]) params.append(paramKeys[key], filterValueSlug(value));
  }
}

export function readShopSort(value: string | null): ShopSort {
  return shopSortOptions.find(([key]) => key === value)?.[0] ?? "featured";
}
