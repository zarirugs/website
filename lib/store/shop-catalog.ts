export type ShopVariant = {
  sku: string;
  size: string;
  pricePaise: number | null;
  stock: number;
  imageId?: string;
  imageUrl?: string;
  imageAlt?: string;
};

export type ShopProduct = {
  sku: string;
  name: string;
  description: string | null;
  categorySlug: string;
  image: string;
  images?: { id: string; url: string; alt: string }[];
  backgroundColor?: string | null;
  imageFit?: "contain" | "cover";
  pricePaise: number | null;
  stock: number;
  sizes?: string[];
  colors?: string[];
  materials?: string[];
  weave?: string | null;
  createdAt?: string;
  popularity?: number;
  imageSource?: "product" | "editorial" | "missing";
  designs?: string[];
  spaces?: string[];
  shapes?: string[];
  synonyms?: string[];
  silkVerified?: boolean;
  isVariant?: boolean;
  parentSku?: string;
  featuredRanks?: Record<string, number>;
  variants?: ShopVariant[];
  preview?: boolean;
};

export type ShopFilters = Record<"size" | "color" | "material" | "weave" | "price" | "design" | "space" | "shape" | "availability", string[]>;
export const emptyFilters: ShopFilters = { size: [], color: [], material: [], weave: [], price: [], design: [], space: [], shape: [], availability: [] };
export type ShopSort = "featured" | "price-asc" | "price-desc" | "popular" | "newest";
export const filterOptions: Record<keyof ShopFilters, string[]> = {
  size: ["3 × 5 ft", "4 × 6 ft", "5 × 8 ft", "6 × 9 ft", "8 × 10 ft", "9 × 12 ft", "Custom size"],
  color: ["Ivory", "Beige", "Brown", "Blue", "Green", "Red", "Grey", "Multicolor"],
  material: ["Wool", "Silk", "Wool & silk", "Cotton", "Jute"],
  weave: ["Hand-knotted", "Hand-tufted", "Flatweave"],
  design: [],
  space: [],
  shape: [],
  availability: ["In stock", "Enquire"],
  price: ["Under ₹50,000", "₹50,000 – ₹1,00,000", "₹1,00,000 and above", "Price on request"],
};
function matchesPrice(price: number | null, value: string) {
  if (value === "Price on request") return price === null;
  if (price === null) return false;
  if (value === "Under ₹50,000") return price < 5000000;
  if (value === "₹50,000 – ₹1,00,000") return price >= 5000000 && price < 10000000;
  return value === "₹1,00,000 and above" && price >= 10000000;
}

export function isGenuineSilkLabel(value: string) {
  return /\bsilk\b/i.test(value) && !/\b(viscose|rayon|art|artificial|faux|bamboo)\b/i.test(value);
}

export function titleCase(value: string) {
  return value.replace(/(^|-)([a-z])/g, (_, separator, letter: string) => (separator ? " " : "") + letter.toUpperCase());
}

export function facetValues(product: ShopProduct, key: keyof ShopFilters): string[] {
  switch (key) {
    case "size": return product.variants?.length ? product.variants.map((variant) => variant.size) : product.sizes ?? [];
    case "color": return product.colors ?? [];
    case "material": return (product.materials ?? []).filter((value) => !/\bsilk\b/i.test(value) || (product.silkVerified && isGenuineSilkLabel(value)));
    case "weave": return product.weave ? [product.weave] : [];
    case "design": return (product.designs ?? []).map(titleCase);
    case "space": return (product.spaces ?? []).map(titleCase);
    case "shape": return product.shapes ?? [];
    case "price": return product.preview ? [] : filterOptions.price.filter((value) => (product.variants?.length ? product.variants : [product]).some((variant) => matchesPrice(variant.pricePaise, value)));
    case "availability": return product.preview ? [] : (product.variants?.length ? product.variants : [product]).map((variant) => variant.stock > 0 ? "In stock" : "Enquire");
  }
}

function accepts(choices: string[], values: string[]) {
  return choices.length === 0 || choices.some((value) => values.includes(value));
}

export function productMatches(product: ShopProduct, filters: ShopFilters) {
  const fields = ["color", "material", "weave", "design", "space", "shape"] as const;
  if (!fields.every((key) => accepts(filters[key], facetValues(product, key)))) return false;
  if (product.preview && (filters.price.length || filters.availability.length)) return false;
  const offers = product.variants?.length
    ? product.variants.map((variant) => ({ ...variant, sizes: [variant.size] }))
    : [{ ...product, sizes: product.sizes ?? [] }];
  return offers.some((offer) => accepts(filters.size, offer.sizes)
    && (!filters.price.length || filters.price.some((value) => matchesPrice(offer.pricePaise, value)))
    && accepts(filters.availability, [offer.stock > 0 ? "In stock" : "Enquire"]));
}

export function searchMatches(product: ShopProduct, query: string) {
  const normalize = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, " ").trim();
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const text = normalize([
    product.name, product.sku, product.description, product.weave,
    ...facetValues(product, "material"), ...product.colors ?? [], ...product.designs ?? [], ...product.spaces ?? [],
    ...product.synonyms ?? [], ...product.variants?.map((variant) => variant.sku) ?? [],
  ].join(" "));
  return terms.every((term) => text.includes(term));
}

export function startingPrice(product: ShopProduct) {
  if (!product.variants?.length) return { price: product.pricePaise, from: false };
  const prices = product.variants.flatMap((variant) => variant.stock > 0 && variant.pricePaise !== null ? [variant.pricePaise] : []);
  return { price: prices.length ? Math.min(...prices) : null, from: new Set(prices).size > 1 };
}

export function featuredProducts(products: ShopProduct[], category = "all") {
  return [...products].sort((a, b) => (a.featuredRanks?.[category] ?? Number.MAX_SAFE_INTEGER) - (b.featuredRanks?.[category] ?? Number.MAX_SAFE_INTEGER));
}

export function sortProducts(products: ShopProduct[], sort: ShopSort) {
  return [...products].sort((a, b) => {
    if (sort === "price-asc" || sort === "price-desc") {
      const first = startingPrice(a).price;
      const second = startingPrice(b).price;
      if (first === null) return second === null ? 0 : 1;
      if (second === null) return -1;
      return (first - second) * (sort === "price-asc" ? 1 : -1);
    }
    if (sort === "popular") return (b.popularity ?? 0) - (a.popularity ?? 0);
    if (sort === "newest") return (Date.parse(b.createdAt ?? "") || 0) - (Date.parse(a.createdAt ?? "") || 0);
    return 0;
  });
}
export function formatPrice(value: number | null) {
  return value === null ? "Price on request" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value / 100);
}
