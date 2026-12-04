import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const [outputArgument] = process.argv.slice(2);
if (!outputArgument) throw new Error("Usage: node scripts/shop/prepare-review.mjs <private-review-directory>");
const output = path.resolve(outputArgument);
const mediaDir = path.join(output, "media");
const { candidates, featured } = JSON.parse(await readFile(new URL("./candidates.json", import.meta.url), "utf8"));
const review = JSON.parse(await readFile(new URL("./preview-media.json", import.meta.url), "utf8"));
const originals = path.join(output, "originals");
await Promise.all([mkdir(originals, { recursive: true }), mkdir(mediaDir, { recursive: true })]);

const craft = { K: "Hand-knotted", T: "Hand-tufted", V: "Handwoven" };
const material = { W: ["Wool"], J: ["Jute"], "W+J": ["Wool", "Jute"] };
const hash = (data) => createHash("sha256").update(data).digest("hex");
const widths = [320, 384, 480, 640, 960, 1440, 1920];

async function sourceImage(source, stem) {
  const parsed = new URL(source);
  if (parsed.protocol !== "https:" || parsed.hostname !== "bhadohirug.in" || !parsed.pathname.startsWith("/cdn/shop/files/")) throw new Error("Unexpected image source");
  const filename = path.join(originals, hash(source));
  const cached = await readFile(filename).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const buffer = cached ?? await fetch(source, { redirect: "error", signal: AbortSignal.timeout(15000) }).then(async (response) => {
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error(`Source photo HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  });
  const metadata = await sharp(buffer).metadata();
  if (!metadata.width || !metadata.height) throw new Error("Invalid original dimensions");
  if (!cached) await writeFile(filename, buffer, { flag: "wx" });
  const master = Math.min(metadata.autoOrient.width, 1920);
  const derivatives = [...new Set([...widths.filter((width) => width < master), master])];
  await Promise.all(derivatives.map(async (width) => {
    const file = path.join(mediaDir, `${stem}-${width}.webp`);
    if (!(await stat(file).catch(() => null))) await sharp(buffer).autoOrient().resize({ width, withoutEnlargement: true }).webp({ quality: width <= 640 ? 79 : width < 1440 ? 84 : 89 }).toFile(file);
  }));
  return { source, hash: hash(buffer), original: [metadata.autoOrient.width, metadata.autoOrient.height], derivatives, url: `/shop-review/${stem}-${master}.webp`, rights: "Bhadohi Rug catalogue image, ZARI review use" };
}

const ids = new Set();
const urls = new Set();
const products = [];
const evidence = [];
const reasons = {
  "ZR-002": "Only one source view listed. Obtain a second real view before preview.",
  "ZR-012": "Construction wording conflicts. Resolve with manufacturing records.",
  "ZR-030": "Reserve ombre colourway. Review alongside ZR-029 without counting it as a second design.",
  "ZR-035": "Product listing retrieval unavailable during this review.",
  "ZR-036": "Product listing retrieval unavailable during this review.",
};
let editorial;
for (const candidate of candidates) {
  const { id, sourceUrl, sourceCraft, sourceMaterial, proposedDesign } = candidate;
  if (ids.has(id) || urls.has(sourceUrl) || !sourceUrl.startsWith("https://bhadohirug.in/products/")) throw new Error(`Invalid or duplicate source: ${id}`);
  ids.add(id);
  urls.add(sourceUrl);
  const config = review[id];
  const entry = {
    ...candidate,
    status: "candidate",
    approved: false,
    sourceProductId: null,
    variantVerification: "Pending authorised export",
    reason: reasons[id] ?? (sourceMaterial === "S?" ? "Genuine silk content and exact composition are unverified." : "Awaiting full photography and commercial review."),
    photos: [],
  };

  if (config && material[sourceMaterial] && craft[sourceCraft]) {
    for (const [role, url, alt] of config.photos) {
      try {
        entry.photos.push({ role, alt, ...await sourceImage(url, `${id.toLowerCase()}-${role}-s1`) });
      } catch (error) {
        console.error(id, role, error.message);
        entry.photos.push({ role, source: url, error: error.message });
      }
    }
    const good = entry.photos.filter((photo) => photo.url);
    const full = good.find((photo) => photo.role === "full");
    if (full && good.length >= 2) {
      entry.status = "media_review";
      entry.reason = "Original photographs inspected for this preview. Owner approval, manufacturing facts and commercial validation are pending.";
      const lifestyle = good.find((photo) => photo.role === "lifestyle");
      if (config.hero && lifestyle) editorial = { url: lifestyle.url, alt: lifestyle.alt, title: candidate.name, sku: id };
      const ranks = Object.fromEntries(Object.entries(featured).flatMap(([slug, order]) => order.includes(id) ? [[slug, order.indexOf(id)]] : []));
      const spaces = ["living-room", "bedroom", "dining-room"].filter((space) => featured[space].includes(id));
      products.push({
        sku: id, name: candidate.name, description: config.description,
        categorySlug: proposedDesign === "traditional" ? "heritage" : "contemporary",
        image: full.url, imageSource: "product", images: good.map((photo) => ({ id: photo.role, url: photo.url, alt: photo.alt })),
        pricePaise: null, stock: 0, weave: craft[sourceCraft], materials: material[sourceMaterial], designs: [proposedDesign],
        colors: config.colors, shapes: config.shapes, spaces, featuredRanks: ranks, preview: true,
      });
    } else entry.reason = "Two usable original photographs, including a full view, are required for preview.";
  }
  evidence.push(entry);
}

const categoryCounts = Object.entries(featured).map(([slug, order]) => ({
  category: slug, featuredCandidates: order.length, featuredInPreview: products.filter((item) => order.includes(item.sku)).length, approved: 0,
}));
await writeFile(path.join(output, "catalogue-preview.json"), JSON.stringify({ products, editorial }, null, 2));
await writeFile(path.join(output, "catalogue-review.json"), JSON.stringify({ candidates: evidence.length, inPreview: products.length, approved: 0, categoryCounts, records: evidence }, null, 2));
console.log(`${products.length} preview designs from ${candidates.length} candidates. Wrote catalogue-preview.json and catalogue-review.json.`);
