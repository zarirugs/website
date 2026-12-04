import { isGenuineSilkLabel, type ShopProduct } from "./shop-catalog";

export const shopGroups = {
  craftsmanship: "Craftsmanship",
  design: "Design",
  material: "Material",
  space: "Space",
} as const;

export type ShopGroup = keyof typeof shopGroups;
export type ShopCategory = { group: ShopGroup; slug: string; title: string; intro: string };

export const shopCategories: readonly ShopCategory[] = [
  { group: "craftsmanship", slug: "hand-knotted", title: "Hand Knotted", intro: "Individual knots give each rug its pattern, depth and character." },
  { group: "craftsmanship", slug: "hand-tufted", title: "Hand Tufted", intro: "Explore expressive silhouettes, carved surfaces and soft wool pile." },
  { group: "design", slug: "traditional", title: "Traditional", intro: "Botanical motifs, framed borders and richly layered patterns." },
  { group: "design", slug: "abstract", title: "Abstract", intro: "Free-form lines and expressive compositions that can set the direction for a room." },
  { group: "design", slug: "minimalist", title: "Minimalist", intro: "Quiet palettes and restrained forms that leave room for the rest of the interior." },
  { group: "design", slug: "textured", title: "Textured", intro: "Relief, weave and shifts in pile reveal different details as the light changes." },
  { group: "material", slug: "wool", title: "Wool", intro: "Explore the different surfaces and handles of wool rugs." },
  { group: "material", slug: "silk", title: "Silk", intro: "Rugs with verified silk content, with composition shown for every piece." },
  { group: "material", slug: "natural-fibres", title: "Natural Fibres", intro: "Jute and other plant fibres bring an earthy handle and visible weave." },
  { group: "space", slug: "living-room", title: "Living Room", intro: "Pieces to bring a seating arrangement together and establish the palette." },
  { group: "space", slug: "bedroom", title: "Bedroom", intro: "Soft textures and quieter palettes for the room you begin and end the day in." },
  { group: "space", slug: "dining-room", title: "Dining Room", intro: "Consider scale around the table and leave room for chairs to pull back." },
];

export function shopSlug(value: string) {
  return value.toLowerCase().trim().replace(/\s*[×x]\s*(?=\d)/g, "x").replace(/\bft\b/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function categoryPath(category: ShopCategory) {
  return `/shop/${category.group}/${category.slug}`;
}

export function findCategory(group: string, slug: string) {
  return shopCategories.find((category) => category.group === group && category.slug === slug);
}

export function categoryMatches(product: ShopProduct, category: ShopCategory) {
  switch (category.group) {
    case "craftsmanship": return shopSlug(product.weave ?? "") === category.slug;
    case "design": return product.designs?.includes(category.slug) ?? false;
    case "space": return product.spaces?.includes(category.slug) ?? false;
    case "material": {
      if (category.slug === "silk") return product.silkVerified === true && product.materials?.some(isGenuineSilkLabel) === true;
      if (category.slug === "wool") return product.materials?.some((value) => /\bwool\b/i.test(value)) ?? false;
      return product.materials?.some((value) => /\b(jute|sisal|hemp|cotton|linen|abaca|seagrass|coir)\b/i.test(value)) ?? false;
    }
  }
}

export function shopRugs(products: ShopProduct[] = []) {
  return products.filter((product) => product.categorySlug !== "bespoke" && !product.isVariant);
}

export function visibleCategories(products: ShopProduct[] = []) {
  const rugs = shopRugs(products);
  return shopCategories.filter((category) => category.slug !== "silk" || rugs.filter((product) => categoryMatches(product, category)).length >= 10);
}
