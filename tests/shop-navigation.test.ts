import { expect, it } from "vitest";
import { categoryMatches, findCategory, visibleCategories } from "@/lib/store/shop-categories";
import { getShopOptions, readShopFilters, writeShopFilters } from "@/lib/store/shop-query";
import { productMatches, searchMatches, type ShopProduct } from "@/lib/store/shop-catalog";

const wool: ShopProduct = {
  sku: "ZARI-J1", name: "Tonal rug", description: null, categorySlug: "contemporary", image: "",
  stock: 1, pricePaise: null, sizes: ["8 × 10 ft"], weave: "Handwoven",
  materials: ["Wool", "Jute"], colors: ["Beige"], designs: ["textured"], spaces: ["living-room"], synonyms: ["flat weave"],
};

it("uses verified construction and composition without mistaking handwoven for knotted or wool for plant fibre", () => {
  expect(categoryMatches(wool, findCategory("craftsmanship", "hand-knotted")!)).toBe(false);
  expect(categoryMatches(wool, findCategory("design", "textured")!)).toBe(true);
  expect(categoryMatches(wool, findCategory("material", "natural-fibres")!)).toBe(true);
  expect(categoryMatches({ ...wool, materials: ["Wool"] }, findCategory("material", "natural-fibres")!)).toBe(false);
});

it("hides silk until ten designs have verified genuine silk", () => {
  const silk = { ...wool, materials: ["Wool", "Silk"], silkVerified: true };
  const rugs = Array.from({ length: 9 }, (_, index) => ({ ...silk, sku: "SILK-" + index }));
  expect(visibleCategories([...rugs, { ...silk, materials: ["Bamboo silk"] }, { ...silk, silkVerified: false }]).some((cat) => cat.slug === "silk")).toBe(false);
  expect(visibleCategories([...rugs, silk]).some((cat) => cat.slug === "silk")).toBe(true);
});

it("normalises URL size labels and retains contradictory filters", () => {
  const query = new URLSearchParams("size=8x10&material=wool");
  const options = getShopOptions([wool]);
  const filters = readShopFilters(query, options);
  expect(filters.size).toEqual(["8 × 10 ft"]);
  expect(productMatches(wool, filters)).toBe(true);
  writeShopFilters(query, filters);
  expect(query.toString()).toContain("size=8x10");
  query.set("craft", "hand-knotted");
  expect(productMatches(wool, readShopFilters(query, options))).toBe(false);
  expect(searchMatches(wool, "beige jute textured flat weave")).toBe(true);
});
