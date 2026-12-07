import { mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { analysePixels, deltaE, hexToLab } from "../../lib/studio/colour.ts";
import { normaliseJpeg, preprocessingVersion, resolutions } from "../../lib/studio/image.ts";
import { rankRoom } from "../../lib/studio/ranking.ts";
import { colours, roomPromptVersion, roomSchemaVersion, roomTypes, techniques, validateRoom } from "../../lib/studio/schema.ts";
import { analyseRoom, defaultModel, estimateNeurons, models, visionAdapter } from "../../lib/studio/vision.ts";

const { values } = parseArgs({ options: {
  live: { type: "boolean", default: false },
  model: { type: "string", multiple: true }, resolution: { type: "string", multiple: true },
  prompt: { type: "string", multiple: true }, case: { type: "string", multiple: true },
  "photos-only": { type: "boolean", default: false },
  catalogue: { type: "string", default: "https://zarirugs.com/api/catalog" },
  designs: { type: "string", default: ".studio-work/catalogue-state.json" },
  directory: { type: "string", default: ".studio-work/benchmark" },
  ratings: { type: "string" },
} });
const modelIds = values.model ?? [defaultModel];
const edges = values.resolution?.map(Number) ?? [...resolutions];
const prompts = values.prompt ?? ["compact", "full"];
if (!modelIds.every((id) => Object.hasOwn(models, id)) || !edges.every((edge) => resolutions.includes(edge)) ||
    !prompts.every((prompt) => prompt === "compact" || prompt === "full")) throw new Error("Unknown model, prompt or image resolution.");

const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const manifest = await readJson(new URL("rooms.json", import.meta.url));
const cases = manifest.filter((entry) => !values.case || values.case.includes(entry.id));
if (!cases.length) throw new Error("No matching benchmark cases.");
const dir = values.directory;
await mkdir(join(dir, "photos"), { recursive: true });
const reportPath = join(dir, values.live ? "live-report.json" : "offline-report.json");
async function atomicJson(path, value) {
  await writeFile(path + ".tmp", JSON.stringify(value, null, 2) + "\n");
  await rename(path + ".tmp", path);
}
async function existing(path, fallback) {
  return readJson(path).catch((error) => { if (error.code === "ENOENT") return fallback; throw error; });
}

async function loadPhoto(entry) {
  const fullSize = values.live || values["photos-only"];
  const file = join(dir, "photos", entry.id + (fullSize ? ".original" : ".preview"));
  try { return await readFile(file); } catch (error) { if (error.code !== "ENOENT") throw error; }
  const url = new URL(fullSize ? entry.photo : entry.preview);
  if (!["https://upload.wikimedia.org", "https://thumb.wikimedia.org"].includes(url.origin)) throw new Error("Unexpected photograph source.");
  const response = await fetch(url, { signal: AbortSignal.timeout(25_000), redirect: "error",
    headers: { "User-Agent": "ZariStudioBenchmark/1.0 (zarirugs.com; licensed evaluation images)" } });
  if (!response.ok || !response.body) throw new Error("Photo HTTP " + response.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 28_000_000) throw new Error("Source image exceeds the benchmark limit.");
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  await sharp(buffer, { limitInputPixels: 80_000_000 }).metadata();
  await writeFile(file, buffer);
  return buffer;
}

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
const budget = Number(process.env.STUDIO_BENCH_NEURONS ?? 2000);
const benchmarkVersion = [roomSchemaVersion, roomPromptVersion, preprocessingVersion, process.env.STUDIO_MODEL_VERSION ?? "1"].join("|");
if (values.live && (!/^[a-f0-9]{32}$/i.test(account ?? "") || !token)) {
  throw new Error("Live benchmark requires CLOUDFLARE_ACCOUNT_ID and a Workers AI–scoped CLOUDFLARE_API_TOKEN.");
}
if (values.live && (!Number.isSafeInteger(budget) || budget < 1 || budget > 8000)) throw new Error("STUDIO_BENCH_NEURONS must be between 1 and 8000.");

async function runThroughCloudflare(model, payload) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
    method: "POST", signal: AbortSignal.timeout(19_000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    const codes = data?.errors?.map((error) => error.code).filter((code) => Number.isSafeInteger(code)).join(",") || "unknown";
    throw new Error(`Cloudflare AI returned HTTP ${response.status} (provider codes ${codes})`);
  }
  return data.result;
}

const observations = {};
const errors = [];
for (const entry of cases) {
  try {
    const image = await loadPhoto(entry);
    const metadata = await sharp(image, { limitInputPixels: 80_000_000 }).metadata();
    observations[entry.id] = { image, width: metadata.width, height: metadata.height,
      sha256: createHash("sha256").update(image).digest("hex") };
  } catch (error) {
    errors.push({ id: entry.id, stage: "photo", error: error.message });
  }
}
if (values["photos-only"]) {
  console.log(JSON.stringify({ available: Object.keys(observations).length, failed: errors }));
  if (errors.length) process.exitCode = 1;
  process.exit();
}

const catalogue = values.catalogue.startsWith("https://") ? await fetch(values.catalogue, { signal: AbortSignal.timeout(9000) }).then((r) => r.json()) : await readJson(values.catalogue);
const saved = await readJson(values.designs);
const catalogueDesigns = Object.entries(saved).map(([sku, entry]) => ({ sku, image: entry.image, design: entry.design, madeToOrder: false }));
const hypothetical = catalogueDesigns.map((rug) => ({ ...rug, madeToOrder: true }));
const emptyProfile = {
  room_type: "unknown", style: "unknown", furniture_type: "unknown", furniture_colour: null, wall_colour: null, floor_colour: null,
  furniture_tone: "unknown", flooring: "unknown", lighting: "unknown", pattern_complexity: "unknown", visual_weight: "unknown",
  colour_temperature: "unknown", accent_colours: [], existing_rug: null,
};

function ranking(profile, designs) {
  if (!profile || !roomTypes.includes(profile.room_type) || ["unknown", "unrelated"].includes(profile.room_type)) return null;
  const start = performance.now();
  let valid = true;
  const byTechnique = Object.fromEntries(techniques.map((choice) => {
    const result = rankRoom(profile, catalogue.products, designs, choice);
    for (const rug of result.recommendations) {
      const source = catalogue.products.find((p) => p.sku === rug.product_id && p.image === rug.image_url);
      const verifiedUrl = "/rugs/" + encodeURIComponent(rug.product_id.toLowerCase());
      const liveOffers = source?.variants?.length ? source.variants : source ? [source] : [];
      valid &&= Boolean(source && rug.product_url === verifiedUrl && (choice === "any" || rug.technique === choice) &&
        (rug.price === null || liveOffers.some((p) => p.pricePaise === Math.round(rug.price * 100))));
    }
    return [choice, result.recommendations.map(({ product_id, label, reason }) => ({ product_id, label, reason }))];
  }));
  return { byTechnique, valid, elapsed_ms: performance.now() - start };
}

function percentile(numbers, rank) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const result = sorted[Math.ceil(sorted.length * rank) - 1];
  return result === undefined ? null : +result.toFixed(3);
}
function nearestColour(hex) {
  const lab = hexToLab(hex);
  return Object.entries(colours).reduce((best, [name, value]) => {
    const distance = deltaE(lab, hexToLab(value));
    return distance < best.distance ? { name, distance } : best;
  }, { name: null, distance: Infinity }).name;
}
function estimated(model, input, output) {
  const neurons = estimateNeurons(model, input, output);
  return { model, input_tokens_assumed: input, output_tokens_assumed: output, neurons,
    capacity_at_8000: Math.floor(8000 / neurons), capacity_at_10000: Math.floor(10000 / neurons) };
}

async function resizedJpeg(image, edge) {
  return sharp(image, { limitInputPixels: 80_000_000 }).rotate()
    .resize(edge, edge, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#f7f4ef" }).jpeg({ quality: 83 })
    .toBuffer({ resolveWithObject: true });
}

const offline = [];
for (const entry of cases) {
  const known = validateRoom({ ...emptyProfile, ...entry.expected });
  if (!known) throw new Error("Invalid reviewed benchmark attributes for " + entry.id);
  const obs = observations[entry.id];
  if (!obs) continue;
  const { data, info } = await sharp(obs.image, { limitInputPixels: 80_000_000 }).rotate()
    .resize(92, 92, { fit: "inside", withoutEnlargement: true }).flatten().toColourspace("srgb")
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const all = analysePixels(data, info.width, info.height, [0, 0, 1, 1]);
  const central = analysePixels(data, info.width, info.height, [0.16, 0.25, 0.84, 0.77]);
  const preprocessing = [];
  for (const edge of edges) {
    const { data: jpeg, info: resized } = await resizedJpeg(obs.image, edge);
    const cleaned = normaliseJpeg(jpeg, edge);
    preprocessing.push({ edge, actual_edge: Math.max(resized.width, resized.height), bytes: cleaned?.length ?? null });
  }
  offline.push({ id: entry.id, source_sha256: obs.sha256, source_dimensions: [obs.width, obs.height], evidence: entry.review_brief,
    preprocessing, manually_labelled: entry.expected, current_catalogue: ranking(known, catalogueDesigns), simulated_made_to_order: ranking(known, hypothetical),
    cv: { global_colour: nearestColour(all.palette[0]), central_colour: nearestColour(central.palette[0]), brightness: central.brightness, contrast: central.contrast } });
}

const pricedScenarios = Object.keys(models).map((model) => estimated(model, models[model].estimatedInput, models[model].outputRate ? 220 : 0));
const fit = offline.filter((r) => r.simulated_made_to_order);
const coloursMeasured = offline.filter((r) => r.manually_labelled.furniture_colour);
const report = { mode: values.live ? "live" : "offline", cases: cases.length, image_errors: errors, photographs_loaded: offline.length, source_size: values.live ? "originals" : "licensed thumbnails",
  cost_scenarios: pricedScenarios,
  preprocessing: edges.map((edge) => {
    const outputs = offline.flatMap((r) => r.preprocessing).filter((r) => r.edge === edge && r.bytes !== null);
    return { requested_edge: edge, valid_jpegs: outputs.length, at_requested_edge: outputs.filter((r) => r.actual_edge === edge).length,
      median_bytes: percentile(outputs.map((r) => r.bytes), .5) };
  }),
  offline_metrics: { rooms_with_rankable_labels: fit.length, current_catalogue_rooms_with_two: fit.filter((r) => r.current_catalogue.byTechnique.any.length >= 2).length,
    simulated_rooms_with_two_candidates: Object.fromEntries(techniques.map((choice) => [choice, fit.filter((r) => r.simulated_made_to_order.byTechnique[choice].length >= 2).length])),
    compliant: fit.every((r) => r.current_catalogue.valid && r.simulated_made_to_order.valid),
    computer_vision_cases: coloursMeasured.length,
    global_colour_agreements: coloursMeasured.filter((r) => r.cv.global_colour === r.manually_labelled.furniture_colour).length,
    central_colour_agreements: coloursMeasured.filter((r) => r.cv.central_colour === r.manually_labelled.furniture_colour).length,
    ranking_three_preferences_p50_ms: percentile(fit.map((r) => r.simulated_made_to_order.elapsed_ms), .50),
    ranking_three_preferences_p95_ms: percentile(fit.map((r) => r.simulated_made_to_order.elapsed_ms), .95),
    independent_suitability_review: null },
  invalid_bytes_rejected: normaliseJpeg(new Uint8Array([1, 2, 3, 4]), 768) === null,
  offline, live_cells: [], live: [],
};

if (values.live) {
  const progressPath = join(dir, "live-progress.json");
  const lockPath = join(dir, ".live.lock");
  const lock = await open(lockPath, "wx").catch(() => { throw new Error("A live benchmark is in progress in this directory."); });
  try {
    const progress = await existing(progressPath, { days: {}, results: {} });
    const configurations = modelIds.flatMap((model) => edges.flatMap((edge) => prompts.map((prompt) => ({ model, edge, prompt }))));
    acquisition: for (const { model, edge, prompt } of configurations) for (const entry of cases) {
      const original = observations[entry.id];
      if (!original) continue;
      const key = [benchmarkVersion, model, edge, prompt, entry.id, original.sha256].join("|");
      if (progress.results[key]) continue;
      const reserve = models[model].reserve;
      const day = new Date().toISOString().slice(0, 10);
      const used = progress.days[day] ?? 0;
      if (used + reserve > budget) { console.warn("Reached the benchmark’s estimated UTC-day allowance. Resume after reset."); break acquisition; }
      const { data: jpeg, info: resized } = await resizedJpeg(original.image, edge);
      const clean = normaliseJpeg(jpeg, edge);
      if (!clean) { errors.push({ id: entry.id, stage: "preprocess", error: "Could not produce a normalised JPEG." }); continue; }
      progress.days[day] = used + reserve;
      await atomicJson(progressPath, progress);
      const elapsed = performance.now();
      let result;
      try {
        result = await analyseRoom(visionAdapter(model, runThroughCloudflare), "data:image/jpeg;base64," + Buffer.from(clean).toString("base64"), 20_000, prompt);
      } catch (error) {
        errors.push({ id: entry.id, model, edge, prompt, stage: "inference", error: error.message });
        if (/HTTP (401|403|429)|3036/.test(error.message)) break acquisition;
        progress.results[key] = { benchmarkVersion, model, edge, prompt, id: entry.id, latency_ms: performance.now() - elapsed, usage: null, profile: null, error: error.message };
        await atomicJson(progressPath, progress);
        continue;
      }
      const ms = performance.now() - elapsed;
      if (result.usage.input !== null && result.usage.output !== null) progress.days[day] += result.usage.neurons - reserve;
      progress.results[key] = { benchmarkVersion, id: entry.id, model, edge, prompt, latency_ms: ms, ...result,
        recommendations_for_review: ranking(result.profile, hypothetical)?.byTechnique ?? null,
        input_edge_px: Math.max(resized.width, resized.height) };
      await atomicJson(progressPath, progress);
    }
    report.live = Object.values(progress.results).filter((r) => r.benchmarkVersion === benchmarkVersion && modelIds.includes(r.model) && edges.includes(r.edge) && prompts.includes(r.prompt) &&
      cases.some((e) => e.id === r.id));
    const reviews = values.ratings ? await readJson(values.ratings) : [];
    for (const { model, edge, prompt } of configurations) {
      const runs = report.live.filter((r) => r.model === model && r.edge === edge && r.prompt === prompt);
      const valid = runs.filter((r) => r.profile);
      const rated = Object.keys(emptyProfile).flatMap((field) => {
        const samples = valid.map((r) => [cases.find((e) => e.id === r.id).expected[field], r.profile[field]]).filter(([expected]) => expected !== undefined);
        return samples.length ? [[field, { exact_matches: samples.filter(([expected, actual]) => expected === actual).length, samples: samples.length }]] : [];
      });
      const neurons = percentile(runs.filter((r) => r.usage).map((r) => r.usage.neurons), .5);
      const acceptedReviews = reviews.filter((review) => {
        if (review.model !== model || review.resolution !== edge || review.prompt !== prompt || !review.reviewer?.trim()) return false;
        const run = runs.find((r) => r.id === review.id);
        const slugs = run?.recommendations_for_review?.any?.map((r) => r.product_id) ?? [];
        return Boolean(run && !["unknown", "unrelated"].includes(cases.find((e) => e.id === review.id).expected.room_type)
          && Array.isArray(review.suitable_skus) && review.suitable_skus.every((sku) => slugs.includes(sku)));
      });
      const byRoom = [...new Map(acceptedReviews.map((r) => [r.id, r])).values()];
      report.live_cells.push({ model, resolution: edge, prompt, attempts: runs.length, targets: cases.length,
        valid_schema: valid.length, attribute_matches: Object.fromEntries(rated),
        negative_false_positives: valid.filter((r) => cases.find((e) => e.id === r.id).expected.room_type === "unrelated" && r.profile.room_type !== "unrelated").length,
        independent_suitability_review: byRoom.length ? { reviewed_rooms: byRoom.length, rooms_with_two_suitable: byRoom.filter((r) => new Set(r.suitable_skus).size >= 2).length } : null, latency_p50_ms: percentile(runs.map((r) => r.latency_ms), .5),
        latency_p95_ms: percentile(runs.map((r) => r.latency_ms), .95), neurons_p50_estimated_from_model_metrics: neurons,
        capacity_at_8000: neurons ? Math.floor(8000 / neurons) : null });
    }
    report.local_estimated_neurons_by_day = progress.days;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
await atomicJson(reportPath, report);
console.log(JSON.stringify({ mode: report.mode, cases: cases.length, offline: report.offline_metrics, preprocessing: report.preprocessing, image_errors: errors, live_cells: report.live_cells, path: reportPath }, null, 2));
if (errors.length) process.exitCode = 1;
