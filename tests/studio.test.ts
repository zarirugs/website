// @vitest-environment node
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { D1Database, D1PreparedStatement } from "@/lib/server/d1";
import type { ShopProduct } from "@/lib/store/shop-catalog";
import { analysePixels, deltaE, hexToLab, rgbToLab } from "@/lib/studio/colour";
import { demoModelRun, demoRoom } from "@/lib/studio/demo";
import { normaliseJpeg, readLimited } from "@/lib/studio/image";
import { rankRoom, type EnrichedRug } from "@/lib/studio/ranking";
import { parseModelObject, validateDesign, validateRoom, type RugDesign } from "@/lib/studio/schema";
import { studioResult } from "@/lib/studio/service";
import { studioSettings } from "@/lib/studio/settings";
import { getUsage, today, writeUsage, type UsageEvent } from "@/lib/studio/storage";
import { analyseRoom, defaultModel, moondreamModel, visionAdapter } from "@/lib/studio/vision";

const design: RugDesign = { design_category: "minimalist", palette_hex: ["#E8D9CA"], colour_temperature: "warm",
  pattern_intensity: "low", texture_intensity: "high", visual_weight: "light", compatible_styles: ["contemporary"] };

function product(sku: string, weave = "Hand-knotted"): ShopProduct {
  return { sku, name: `Design ${sku}`, description: null, categorySlug: "shop", image: "/images/example.webp", imageSource: "product",
    pricePaise: 899900, stock: 2, weave, spaces: ["living-room"], materials: ["Wool"], sizes: ["5 × 8 ft"] };
}

function enrich(p: ShopProduct, override: Partial<RugDesign> = {}): EnrichedRug {
  return { sku: p.sku, image: p.image, design: { ...design, ...override }, madeToOrder: false };
}

function databaseFromSQLite(sqlite: DatabaseSync): D1Database {
  const prepare = (sql: string, args: SQLInputValue[] = []): D1PreparedStatement => ({
    bind: (...values) => prepare(sql, values as SQLInputValue[]),
    first: async <T>() => (sqlite.prepare(sql).get(...args) ?? null) as T | null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...args) as T[] }),
    run: async () => { sqlite.prepare(sql).run(...args); return { results: [] }; },
  });
  return { prepare, batch: async <T>(statements: D1PreparedStatement[]) => Promise.all(statements.map((s) => s.all<T>())) };
}

describe("Studio image and visual profiles", () => {
  it("calculates perceptual lightness, distance and a region-aware palette", () => {
    expect(rgbToLab([255, 255, 255])[0]).toBeCloseTo(100, 3);
    expect(rgbToLab([0, 0, 0])).toEqual([0, 0, 0]);
    expect(deltaE(hexToLab("#ff0000"), hexToLab("#00ff00"))).toBeGreaterThan(100);
    const data = new Uint8Array(12 * 12 * 3).fill(255);
    for (let y = 4; y < 8; y++) for (let x = 4; x < 8; x++) data.set([100, 112, 64], (y * 12 + x) * 3);
    expect(analysePixels(data, 12, 12, [0, 0, 1, 1]).palette[0]).toBe("#ffffff");
    expect(analysePixels(data, 12, 12, [0.34, 0.34, 0.66, 0.66]).palette[0]).toBe("#647040");
  });

  it("validates and strips metadata from bounded JPEGs", async () => {
    const bytes = await sharp({ create: { width: 64, height: 80, channels: 3, background: "#997c72" } })
      .withMetadata({ orientation: 6, exif: { IFD0: { Artist: "Private room photographer" } } }).jpeg().toBuffer();
    const cleaned = normaliseJpeg(bytes, 512);
    expect(cleaned).not.toBeNull();
    const metadata = await sharp(cleaned!).metadata();
    expect(metadata).toMatchObject({ width: 64, height: 80 });
    expect(metadata.exif).toBeUndefined();
    expect(Buffer.from(cleaned!).includes(Buffer.from("Private room photographer"))).toBe(false);
    expect(normaliseJpeg(bytes, 60)).toBeNull();
    expect(normaliseJpeg(Buffer.concat([bytes, Buffer.from([0])]), 512)).toBeNull();
    expect(normaliseJpeg(await sharp(bytes).png().toBuffer(), 512)).toBeNull();
    expect(normaliseJpeg(await sharp(bytes).jpeg({ progressive: true }).toBuffer(), 512)).toBeNull();
    expect(await readLimited(new Request("https://local", { method: "POST", body: "123456" }), 3)).toBeNull();
  });

  it("repairs wrapping and trailing commas, then rejects malformed or extra fields", () => {
    const json = JSON.stringify(demoRoom);
    expect(validateRoom(parseModelObject("Here it is. ```json\n" + json.replace(/}$/, ",}") + "\n```"))).toEqual(demoRoom);
    expect(validateRoom({ ...demoRoom, furniture_colour: null, existing_rug: null })).toBeTruthy();
    expect(validateRoom({ ...demoRoom, wall_colour: "made up" })).toBeNull();
    expect(validateRoom({ ...demoRoom, floor_colour: undefined })).toBeNull();
    expect(validateRoom({ ...demoRoom, address: "irrelevant" })).toBeNull();
    expect(validateDesign({ ...design, palette_hex: ["red"] })).toBeNull();
    expect(validateDesign({ ...design, price: 90 })).toBeNull();
  });

  it("maps Clef Flash typed decisions and keeps uncertain attributes unknown", async () => {
    const run = vi.fn(async () => {
      const sample = await demoModelRun(defaultModel, {});
      const { answers } = sample as { answers: Record<string, unknown> };
      return {
        answers: { ...answers, floor_colour: { type: "choice", choice: "light_beige", confidence: .2, probabilities: { light_beige: .2 } },
          existing_rug: { type: "noul", noul: .6 } },
        usage: { input_tokens: 2400, output_tokens: 999 },
      };
    });
    const image = "data:image/jpeg;base64,YQ==";
    const result = await analyseRoom(visionAdapter(defaultModel, run), image, 1000);
    expect(run).toHaveBeenCalledWith(defaultModel, expect.objectContaining({ model: "clef-flash", images: [image] }));
    expect(result.profile).toMatchObject({ room_type: "living_room", furniture_colour: "olive_green",
      accent_colours: ["terracotta"], floor_colour: null, existing_rug: null });
    expect(result.usage).toEqual({ input: 2400, output: 999, neurons: 9 });
  });

  it("uses the documented Moondream response, reads usage and times out without a retry", async () => {
    const run = vi.fn(async () => ({ answer: JSON.stringify(demoRoom), metrics: { input_tokens: 1200, output_tokens: 200 } }));
    const result = await analyseRoom(visionAdapter(moondreamModel, run), "data:image/jpeg;base64,YQ==", 1000);
    expect(result.profile).toEqual(demoRoom);
    expect(result.usage).toEqual({ input: 1200, output: 200, neurons: 51 });
    expect(run).toHaveBeenCalledWith(moondreamModel, expect.objectContaining({ image: "data:image/jpeg;base64,YQ==", reasoning: false }));
    const stalled = vi.fn(() => new Promise(() => {}));
    await expect(analyseRoom(visionAdapter(moondreamModel, stalled), "data:image/jpeg;base64,YQ==", 10)).rejects.toThrow("vision_timeout");
    expect(stalled).toHaveBeenCalledTimes(1);
  });
});

describe("Studio rankings", () => {
  const knotted = product("ZR-A");
  const tufted = product("ZR-B", "Hand-tufted");
  const other = product("ZR-C", "Handwoven");

  it("enforces technique, known spaces, catalogue media and sellability", () => {
    const wrongSpace = { ...product("ZR-D"), spaces: ["dining-room"] };
    const out = { ...product("ZR-E"), stock: 0 };
    const missing = { ...product("ZR-F"), imageSource: "editorial" as const };
    const list = [knotted, tufted, other, wrongSpace, out, missing];
    const items = rankRoom(demoRoom, list, list.map((p) => enrich(p)), "hand_knotted").recommendations;
    expect(items.map((item) => item.product_id)).toEqual(["ZR-A"]);
    expect(items[0]).toMatchObject({ price: 8999, product_url: "/rugs/zr-a", sizes: ["5 × 8 ft"], materials: ["Wool"] });
    expect(rankRoom(demoRoom, [{ ...knotted, image: "/new.webp" }], [enrich(knotted)], "any").recommendations).toEqual([]);
    expect(rankRoom(demoRoom, [out], [{ ...enrich(out), madeToOrder: true }], "any").recommendations[0].availability).toBe("made_to_order");
  });

  it("uses current available variants and verified enquiry pricing", () => {
    const variants = [{ sku: "1", stock: 0, size: "small", pricePaise: 100 }, { sku: "2", stock: 4, size: "large", pricePaise: 1200000 }];
    const p = { ...knotted, variants };
    expect(rankRoom(demoRoom, [p], [enrich(p)], "any").recommendations[0]).toMatchObject({ price: 12000, sizes: ["large"], price_from: false });
    const unpriced = { ...knotted, pricePaise: null, stock: 0 };
    expect(rankRoom(demoRoom, [unpriced], [{ ...enrich(unpriced), madeToOrder: true }], "any").recommendations[0].price).toBeNull();
  });

  it("avoids duplicates and overcrowding, and anchors reasons in the observed room", () => {
    const duplicate = { ...knotted, sku: "ZR-Z" };
    const rugs = [knotted, duplicate, tufted, other];
    const metadata = [enrich(knotted), enrich(duplicate), enrich(tufted, { design_category: "abstract", palette_hex: ["#2D446C"], pattern_intensity: "medium" }),
      enrich(other, { design_category: "traditional", palette_hex: ["#A93F34"], pattern_intensity: "high" })];
    const result = rankRoom({ ...demoRoom, accent_colours: [], furniture_tone: "unknown", pattern_complexity: "high" }, rugs, metadata, "any");
    expect(result.recommendations[0].product_id).toBe(knotted.sku);
    expect(result.recommendations.some((rug) => rug.product_id === duplicate.sku)).toBe(false);
    expect(result.recommendations[0].reason).toMatch(/olive green sofa/);
    expect(result.recommendations[0].reason.split(/\s+/).length).toBeGreaterThanOrEqual(25);
    expect(result.debug[0].factors.pattern).toBe(1);
  });
});

describe("Studio D1-backed recommendation service", () => {
  let sqlite: DatabaseSync;
  let database: D1Database;
  const config = studioSettings({ STUDIO_ENABLED: "1", STUDIO_MODEL: moondreamModel, STUDIO_CACHE_SECRET: "studio-demo-test-key", STUDIO_DAILY_NEURONS: "500" });
  const event = (): UsageEvent => ({ day: today(), model: moondreamModel, outcome: "", cacheHit: false, called: false, input: null,
    output: null, neurons: 0, inferenceMs: null, responseMs: 0 });
  const photo = Uint8Array.from([1, 2, 3]);
  const knotted = product("ZR-A");
  const tufted = product("ZR-B", "Hand-tufted");

  beforeEach(() => {
    sqlite = new DatabaseSync(":memory:");
    sqlite.exec("CREATE TABLE inventory_items (sku TEXT PRIMARY KEY)");
    sqlite.exec(readFileSync(new URL("../db/migrations/0023_zari_studio.sql", import.meta.url), "utf8"));
    database = databaseFromSQLite(sqlite);
  });

  function dependencies(settings = config) {
    const run = vi.fn(async () => ({ answer: JSON.stringify(demoRoom), metrics: { input_tokens: 1000, output_tokens: 200 } }));
    const data = { products: [knotted, tufted], designs: [enrich(knotted), enrich(tufted)] };
    return { database, config: settings, run, demo: false, getRugs: async () => data, data };
  }

  it("caches once, scopes analysis IDs and reranks the current catalogue", async () => {
    const deps = dependencies();
    const usage = event();
    const first = await studioResult(deps, "visitor-one", { technique: "hand_knotted", photo }, usage);
    expect(first.recommendations[0].technique).toBe("hand_knotted");
    expect(usage).toMatchObject({ called: true, outcome: "recommended", neurons: 46 });
    const refinement = event();
    await expect(studioResult(deps, "visitor-two", { technique: "hand_tufted", analysisId: first.analysis_id }, event())).rejects.toMatchObject({ status: 410 });
    const changed = await studioResult(deps, "visitor-one", { technique: "hand_tufted", analysisId: first.analysis_id }, refinement);
    expect(changed.recommendations[0].technique).toBe("hand_tufted");
    expect(refinement).toMatchObject({ cacheHit: true, called: false, neurons: 0 });
    deps.data.products = [knotted];
    const rerun = await studioResult(deps, "visitor-one", { technique: "hand_tufted", photo }, event());
    expect(rerun.analysis_id).toBe(first.analysis_id);
    expect(rerun.recommendations).toEqual([]);
    expect(deps.run).toHaveBeenCalledTimes(1);
    sqlite.prepare("UPDATE studio_room_cache SET expires_at = 0").run();
    await expect(studioResult(deps, "visitor-one", { technique: "any", analysisId: first.analysis_id }, event())).rejects.toMatchObject({ status: 410 });
  });

  it("reserves atomically across concurrent uncached requests", async () => {
    const deps = dependencies({ ...config, budget: config.reserve });
    let release!: () => void;
    const running = new Promise<void>((resolve) => { release = resolve; });
    const stub = await deps.run();
    deps.run.mockClear();
    deps.run.mockImplementationOnce(async () => { await running; return stub; });
    const first = studioResult(deps, "visitor-one", { technique: "any", photo }, event());
    await vi.waitFor(() => expect(deps.run).toHaveBeenCalledOnce());
    await expect(studioResult(deps, "visitor-one", { technique: "any", photo }, event())).rejects.toMatchObject({ code: "pending" });
    await expect(studioResult(deps, "visitor-two", { technique: "any", photo }, event())).rejects.toMatchObject({ code: "quota" });
    release();
    await first;
    expect(deps.run).toHaveBeenCalledOnce();
  });

  it("handles invalid model JSON and provider quota without a fallback model", async () => {
    const deps = dependencies();
    deps.run.mockResolvedValueOnce({ answer: "invalid", metrics: { input_tokens: 100, output_tokens: 3 } });
    await expect(studioResult(deps, "visitor-one", { technique: "any", photo }, event())).rejects.toMatchObject({ code: "malformed" });
    deps.run.mockRejectedValueOnce(new Error("Cloudflare free quota exceeded"));
    await expect(studioResult(deps, "visitor-two", { technique: "any", photo }, event())).rejects.toMatchObject({ code: "provider_quota" });
    expect(deps.run).toHaveBeenCalledTimes(2);
  });

  it("writes privacy-safe usage aggregates with cache hits and latency", async () => {
    const deps = dependencies();
    const usage = event();
    await studioResult(deps, "visitor-one", { technique: "any", photo }, usage);
    await writeUsage(database, { ...usage, responseMs: 100 });
    await writeUsage(database, { ...event(), outcome: "recommended", cacheHit: true, responseMs: 10 });
    expect(await getUsage(database, config.budget)).toMatchObject({ requests: 2, cache_hits: 1, model_calls: 1,
      cache_hit_rate: .5, response_p50_ms: 10, response_p95_ms: 100, estimated_remaining_neurons: 454, actual_account_neurons: null });
  });
});
