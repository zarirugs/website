import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { analysePixels, hexToLab } from "../../lib/studio/colour.ts";
import { designCategories, metadataVersion, validateDesign } from "../../lib/studio/schema.ts";

const { values } = parseArgs({ options: {
  catalogue: { type: "string", default: "https://zarirugs.com/api/catalog" },
  state: { type: "string", default: ".studio-work/catalogue-state.json" },
  output: { type: "string", default: ".studio-work/catalogue-designs.sql" },
  review: { type: "string", default: "scripts/studio/catalogue-review.json" },
  limit: { type: "string", default: "100" },
} });

const stylesByCategory = {
  traditional: ["traditional_indian", "eclectic"], abstract: ["modern", "contemporary", "eclectic"],
  minimalist: ["minimalist", "japandi", "scandinavian", "contemporary"], textured: ["japandi", "contemporary", "bohemian"],
  geometric: ["modern", "contemporary", "industrial"], botanical: ["traditional_indian", "bohemian", "eclectic"], other: ["contemporary"],
};
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const hash = (...parts) => {
  const digest = createHash("sha256");
  for (const part of parts) digest.update(part);
  return digest.digest("hex");
};
const escaped = (value) => "'" + String(value).replaceAll("'", "''") + "'";
async function saveAtomic(path, data) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + "." + process.pid + ".tmp";
  await writeFile(temporary, data);
  await rename(temporary, path);
}

async function loadUrl(url, limit) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), redirect: "error" });
  if (!response.ok || !response.body) throw new Error("HTTP " + response.status);
  const chunks = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.byteLength;
    if (size > limit) throw new Error("Source exceeded the download limit.");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

const catalogueUrl = values.catalogue.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(values.catalogue);
const origin = catalogueUrl ? new URL(values.catalogue).origin : "https://zarirugs.com";
const catalogue = catalogueUrl ? JSON.parse((await loadUrl(values.catalogue, 4_000_000)).toString()) : await readJson(values.catalogue);
const review = await readJson(values.review);
const state = await readJson(values.state).catch((error) => { if (error.code === "ENOENT") return {}; throw error; });
const rows = new Set();
let changed = 0;
let skipped = 0;
let failures = 0;
const limit = Number(values.limit);
if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("--limit must be a positive integer.");

async function photo(product) {
  const safe = /^\/(?![\/\\])/.test(product.image);
  if (safe && !product.image.includes("..") && !product.image.includes("%")) {
    const buffer = await readFile(join("public", product.image)).catch((error) => { if (error.code === "ENOENT") return null; throw error; });
    if (buffer) return buffer;
  }
  const url = new URL(product.image, origin);
  if (!safe && url.protocol !== "https:") throw new Error("Photo URL must use HTTPS.");
  return loadUrl(url, 8_000_000);
}

for (const product of catalogue.products) {
  if (!product.sku || !product.image || !product.weave || product.imageSource !== "product" || product.isVariant) continue;
  const previous = state[product.sku];
  const manual = review[product.sku];
  try {
    if (changed >= limit && !previous) continue;
    const image = await photo(product);
    const imageHash = hash(image);
    const revision = hash(imageHash, JSON.stringify([product.image, product.designs, product.spaces, product.weave, metadataVersion, manual]));
    if (previous?.revision === revision) { rows.add(product.sku); skipped++; continue; }
    if (manual && manual.image_sha256 !== imageHash) {
      throw new Error("The reviewed photograph changed. Update the review entry after examining the new image.");
    }
    if (changed >= limit) continue;
    const { data, info } = await sharp(image, { limitInputPixels: 40_000_000 }).rotate()
      .resize({ width: 88, height: 88, fit: "inside", withoutEnlargement: true }).flatten({ background: "#f5f2ec" })
      .toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const visual = analysePixels(data, info.width, info.height);
    const category = product.designs?.find((design) => designCategories.includes(design)) ?? "other";
    const design = validateDesign(manual?.design ?? {
      design_category: category, palette_hex: visual.palette, colour_temperature: visual.temperature,
      pattern_intensity: category === "traditional" || visual.contrast > 28 ? "high" : visual.contrast > 14 ? "medium" : "low",
      texture_intensity: category === "textured" ? "high" : "unknown",
      visual_weight: hexToLab(visual.palette[0] ?? "#888888")[0] > 65 ? "light" : visual.brightness < 44 ? "heavy" : "medium",
      compatible_styles: stylesByCategory[category],
    });
    if (!design) throw new Error("Design attributes failed validation.");
    state[product.sku] = { revision, imageHash,
      image: product.image, design, manualLock: Boolean(manual), schemaVersion: metadataVersion };
    await saveAtomic(values.state, JSON.stringify(state, null, 2) + "\n");
    rows.add(product.sku);
    changed++;
  } catch (error) {
    console.error(product.sku + " " + error.message);
    failures++;
  }
}

const sql = [...rows].map((sku) => {
  const { revision, image, design, schemaVersion, manualLock } = state[sku];
  return `INSERT INTO studio_rug_designs (sku, image_url, source_hash, schema_version, design_json, manual_lock)
SELECT ${escaped(sku)}, ${escaped(image)}, ${escaped(revision)}, ${schemaVersion}, ${escaped(JSON.stringify(design))}, ${Number(manualLock)}
WHERE EXISTS (SELECT 1 FROM inventory_items WHERE sku = ${escaped(sku)})
ON CONFLICT(sku) DO UPDATE SET image_url = excluded.image_url, source_hash = excluded.source_hash,
schema_version = excluded.schema_version, design_json = excluded.design_json, manual_lock = excluded.manual_lock, updated_at = CURRENT_TIMESTAMP
WHERE studio_rug_designs.manual_lock = 0 AND studio_rug_designs.source_hash <> excluded.source_hash;`;
});
await saveAtomic(values.output, "-- Generated by scripts/studio/enrich.mjs. This file contains design attributes only.\n" + sql.join("\n\n") + "\n");
console.log(JSON.stringify({ changed, skipped, failures, exported: rows.size, output: resolve(values.output) }));
if (failures) process.exitCode = 1;
