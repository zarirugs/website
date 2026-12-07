import { productPath } from "../store/catalog.ts";
import type { ShopProduct } from "../store/shop-catalog.ts";
import { chroma, deltaE, harmony, hexToLab } from "./colour.ts";
import { colourName, colours, type Colour, type RoomProfile, type RugDesign, type Technique } from "./schema.ts";

export type EnrichedRug = { sku: string; image: string; design: RugDesign | null; madeToOrder: boolean };
export type Recommendation = {
  product_id: string; product_name: string; product_url: string; image_url: string;
  price: number | null; currency: "INR"; price_from: boolean; technique: Exclude<Technique, "any"> | "handwoven" | "flatweave";
  materials: string[]; sizes: string[]; availability: "in_stock" | "made_to_order";
  label: string; design_intention: string; reason: string;
};
type Candidate = Omit<Recommendation, "label" | "design_intention" | "reason"> & { design: RugDesign; spaces: string[] };
export type StudioResult = { analysis_id: string; room_profile: RoomProfile; recommendations: Recommendation[]; demo?: true };

export const defaultWeights = { colour: 30, style: 25, pattern: 15, texture: 10, room: 10, contrast: 10 };
export type Weights = typeof defaultWeights;
export type RankingOptions = { weights: Weights; minimum: number; diversity: number };
export const defaultRanking = { weights: defaultWeights, minimum: 0.62, diversity: 0.23 };
const colourLabs = Object.fromEntries(Object.entries(colours).map(([key, hex]) => [key, hexToLab(hex)])) as Record<Colour, ReturnType<typeof hexToLab>>;
const paletteNames = Object.entries(colourLabs) as [Colour, ReturnType<typeof hexToLab>][];

function validImage(path: string) {
  return /^\/(?![\/\\])/.test(path) || /^https:\/\//i.test(path);
}

function techniqueFor(weave?: string | null): Candidate["technique"] | undefined {
  const key = weave?.trim().toLowerCase().replace(/[\s_‐‑–-]/g, "");
  if (key === "handtufted") return "hand_tufted";
  if (key === "handknotted") return "hand_knotted";
  if (key === "handwoven") return "handwoven";
  if (key === "flatweave") return "flatweave";
}

function candidate(product: ShopProduct, metadata: EnrichedRug | undefined, room: RoomProfile, preference: Technique): Candidate | null {
  const technique = techniqueFor(product.weave);
  if (!metadata?.design || metadata.image !== product.image || !technique || (preference !== "any" && technique !== preference) ||
      !product.sku || !product.name.trim() || !validImage(product.image) || product.imageSource !== "product" || product.isVariant) return null;

  const offers = product.variants?.length ? product.variants : [product];
  const inStock = offers.filter((offer) => offer.stock > 0);
  if (!inStock.length && !metadata.madeToOrder) return null;
  const eligible = metadata.madeToOrder ? offers : inStock;
  const prices = eligible.map(({ pricePaise }) => pricePaise).filter((price): price is number => price !== null && Number.isSafeInteger(price) && price > 0);
  const price = prices.length ? Math.min(...prices) / 100 : null;
  const spaces = product.spaces ?? [];
  if (spaces.length && !["unknown", "other"].includes(room.room_type) && !spaces.includes(room.room_type.replaceAll("_", "-"))) return null;

  return {
    product_id: product.sku, product_name: product.name, product_url: productPath(product.sku), image_url: product.image,
    price, currency: "INR", price_from: price !== null && eligible.length > 1 && (prices.length !== eligible.length || new Set(prices).size > 1),
    technique, materials: product.materials ?? [], sizes: product.variants?.length ? product.variants.filter((offer) => eligible.includes(offer)).map(({ size }) => size) : product.sizes ?? [],
    availability: inStock.length ? "in_stock" : "made_to_order", design: metadata.design, spaces,
  };
}

const styleNeighbours: Partial<Record<RoomProfile["style"], RoomProfile["style"][]>> = {
  traditional_indian: ["contemporary", "eclectic", "bohemian"],
  contemporary: ["modern", "minimalist", "luxury_contemporary", "traditional_indian"],
  minimalist: ["japandi", "scandinavian", "modern", "contemporary"],
  japandi: ["scandinavian", "minimalist", "contemporary"],
  scandinavian: ["japandi", "minimalist", "modern"],
  modern: ["contemporary", "industrial", "minimalist"],
  industrial: ["modern", "contemporary", "eclectic"],
  eclectic: ["bohemian", "traditional_indian", "contemporary"],
  bohemian: ["eclectic", "traditional_indian", "japandi"],
  luxury_contemporary: ["contemporary", "modern", "traditional_indian"],
};

function patternBalance(room: RoomProfile, rug: RugDesign) {
  if (rug.pattern_intensity === "unknown") return 0.56;
  if (room.pattern_complexity === "high") return { low: 1, medium: 0.65, high: 0.21 }[rug.pattern_intensity];
  if (room.pattern_complexity === "low") return { low: rug.texture_intensity === "high" ? 0.94 : 0.84, medium: 0.98, high: 0.87 }[rug.pattern_intensity];
  return { low: 0.85, medium: 0.82, high: 0.55 }[rug.pattern_intensity];
}

function evaluate(room: RoomProfile, rug: Candidate) {
  const design = rug.design;
  const [main, ...secondary] = design.palette_hex.map(hexToLab);
  const furniture = room.furniture_colour ? colourLabs[room.furniture_colour] : null;
  const wall = room.wall_colour ? colourLabs[room.wall_colour] : null;
  const floor = room.floor_colour ? colourLabs[room.floor_colour] : null;
  const accents = room.accent_colours.map((key) => ({ key, similarity: Math.min(...[main, ...secondary].map((tone) => deltaE(tone, colourLabs[key]))) }));
  const accent = accents.sort((a, b) => a.similarity - b.similarity)[0];
  const surfaces = [[furniture, 0.60], [floor, 0.25], [wall, 0.15]] as const;
  let colour = surfaces.reduce((total, [tone, weight]) => total + (tone ? harmony(main, tone) : 0.69) * weight, 0);
  const warmWood = room.furniture_tone === "warm_wood" && design.colour_temperature === "warm";
  if (warmWood || (design.colour_temperature === room.colour_temperature && room.colour_temperature !== "unknown")) colour += 0.055;
  if (accent && accent.similarity < 25) colour += 0.08;
  if (room.accent_colours.length >= 2 && chroma(main) < 17) colour += 0.07;
  const style = design.compatible_styles.includes(room.style) ? 1 : room.style === "unknown" ? 0.72 :
    styleNeighbours[room.style]?.some((value) => design.compatible_styles.includes(value)) ? 0.82 : 0.52;
  const hardFloor = ["marble_like", "tile_like", "granite_like", "concrete_like"].includes(room.flooring);
  const textured = design.texture_intensity === "high";
  const texture = textured && (hardFloor || room.room_type === "bedroom") ? 0.99 :
    textured && (room.room_type === "dining_room" || room.flooring === "carpeted") ? 0.59 : 0.76;
  const usefulContrast = (room.visual_weight === "heavy" && design.visual_weight === "light") ||
    (room.lighting === "dim" && design.visual_weight === "light");
  const contrast = usefulContrast ? 0.98 : floor ? Math.max(0.45, 0.94 - Math.abs(Math.abs(main[0] - floor[0]) - 23) / 95) : 0.73;
  const nearestTone = paletteNames.reduce<{ key: Colour | null; distance: number }>((nearest, [key, lab]) => {
    const distance = deltaE(main, lab);
    return distance < nearest.distance ? { key, distance } : nearest;
  }, { key: null, distance: 16 });
  return { rugTone: nearestTone.key, scores: { colour: Math.min(1, colour), style, pattern: patternBalance(room, design), texture,
    room: rug.spaces.includes(room.room_type.replaceAll("_", "-")) ? 1 : 0.70, contrast },
    accent: accent && accent.similarity < 25 ? accent.key : null, hardFloor, warmWood, usefulContrast,
    neutral: chroma(main) < 17, statement: design.pattern_intensity === "high" || chroma(main) > 36 || design.visual_weight === "heavy" };
}

function similarity(a: Candidate, b: Candidate) {
  const colour = Math.max(0, 1 - deltaE(hexToLab(a.design.palette_hex[0]), hexToLab(b.design.palette_hex[0])) / 48);
  const pattern = a.design.pattern_intensity === b.design.pattern_intensity ? 0.2 : 0;
  const category = a.design.design_category === b.design.design_category ? 0.25 : 0;
  return 0.55 * colour + pattern + category;
}

type Fit = ReturnType<typeof evaluate>;

function explain(room: RoomProfile, rug: Candidate, fit: Fit, index: number, statement: boolean) {
  const name = rug.product_name;
  const furniture = room.furniture_type === "unknown" || room.furniture_type === "other" ? "main furniture" : room.furniture_type.replaceAll("_", " ");
  const anchor = room.furniture_colour ? `your ${colourName(room.furniture_colour)} ${furniture}` :
    room.floor_colour ? `your ${colourName(room.floor_colour)} floor` : room.wall_colour ? `your ${colourName(room.wall_colour)} walls` : null;
  const roomLabel = !["unknown", "other"].includes(room.room_type) ? room.room_type.replaceAll("_", " ") : "space";
  let first: string;
  if (fit.accent) first = `${name} picks up the ${colourName(fit.accent)} accents visible in your ${roomLabel}, carrying that colour down to the floor.`;
  else if (fit.warmWood) first = `The warm palette of ${name} works with the warm wood tones visible in your furniture, creating a cohesive base for the room.`;
  else if (fit.usefulContrast) first = `The lighter palette of ${name} gives ${anchor ?? `your ${roomLabel}`} a clearer outline and helps the floor feel more open.`;
  else if (anchor && fit.rugTone) first = index === 0
    ? `The ${colourName(fit.rugTone)} tones in ${name} sit comfortably alongside ${anchor}, giving the room a grounded starting point.`
    : `Set ${name} alongside ${anchor} to bring a ${colourName(fit.rugTone)} note into the arrangement and give the floor a distinct presence.`;
  else if (anchor) first = `Alongside ${anchor}, the ${fit.neutral ? "tonal" : "muted"} palette of ${name} ties the floor to the furnishings already in view.`;
  else first = `${name} gives your ${roomLabel} a ${fit.neutral ? "tonal" : "defined"} base and gives the arrangement a clear centre from which to build the rest of the scheme.`;

  if (room.pattern_complexity === "high" && rug.design.pattern_intensity === "low") return first + " Its restrained pattern gives the busier furnishings some breathing room.";
  if (fit.hardFloor && rug.design.texture_intensity === "high") return first + " The rug’s pronounced texture brings depth to the smooth-looking floor.";
  if (statement && room.pattern_complexity === "low") return first + " The quieter furnishings leave room for the rug to take the lead.";
  if (fit.scores.style === 1) return first + ` Its design also suits the ${room.style.replaceAll("_", " ")} character of the room.`;
  return first + (index === 0 ? " Use it to define a single zone within the room." : " Let the rug set the direction for the accessories nearby.");
}

export function rankRoom(room: RoomProfile, products: ShopProduct[], metadata: EnrichedRug[], preference: Technique, options = defaultRanking) {
  const bySku = new Map(metadata.map((row) => [row.sku, row]));
  const weightEntries = Object.entries(options.weights) as [keyof Weights, number][];
  const total = weightEntries.reduce((sum, [, weight]) => sum + weight, 0);
  const scored = products.flatMap((product) => {
    const rug = candidate(product, bySku.get(product.sku), room, preference);
    if (!rug) return [];
    const fit = evaluate(room, rug);
    const score = weightEntries.reduce((sum, [key, weight]) => sum + fit.scores[key] * weight, 0) / total;
    return score >= options.minimum ? [{ rug, fit, score }] : [];
  }).sort((a, b) => b.score - a.score || a.rug.product_id.localeCompare(b.rug.product_id));

  if (!scored.length || room.room_type === "unrelated") return { recommendations: [], debug: [] };
  const selected = [scored[0]];
  const pool = scored.slice(1).filter(({ score }) => score >= scored[0].score - 0.18);
  while (selected.length < 3 && pool.length) {
    const distinct = pool.map((entry) => {
      const nearest = Math.max(...selected.map((previous) => similarity(previous.rug, entry.rug)));
      const expressive = selected.length === 2 && entry.fit.statement && room.pattern_complexity !== "high" ? 0.035 : 0;
      return { entry, nearest, value: entry.score - options.diversity * nearest + expressive };
    }).filter(({ nearest }) => nearest < 0.88).sort((a, b) => b.value - a.value);
    if (!distinct.length) break;
    const next = distinct[0].entry;
    selected.push(next);
    pool.splice(pool.indexOf(next), 1);
  }
  const recommendations = selected.map(({ rug, fit }, index) => {
    const statement = index === 2 && fit.statement && room.pattern_complexity !== "high";
    const design_intention = statement ? "A statement for your space" : fit.neutral ? "Calm and sophisticated" :
      rug.design.colour_temperature === "warm" ? "Warm and expressive" : "Balanced and timeless";
    const { design: _design, spaces: _spaces, ...product } = rug;
    void _design;
    void _spaces;
    return { ...product, label: index === 0 ? "Best match" : design_intention, design_intention, reason: explain(room, rug, fit, index, statement) };
  });
  return { recommendations, debug: selected.map(({ rug, score, fit }) => ({ sku: rug.product_id, score, factors: fit.scores })) };
}
