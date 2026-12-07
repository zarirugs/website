import type { D1Database } from "@/lib/server/d1";
import { Buffer } from "node:buffer";
import { bytesToBase64Url } from "@/lib/server/crypto";
import type { ShopProduct } from "@/lib/store/shop-catalog";
import { preprocessingVersion } from "./image";
import { rankRoom, type EnrichedRug, type StudioResult } from "./ranking";
import { record, roomPromptVersion, roomSchemaVersion, type RoomProfile, type Technique } from "./schema";
import type { studioSettings } from "./settings";
import { cachedRoom, cacheById, cacheByKey, claimRoom, keyedHash, releaseRoom, reserveBudget, settleBudget, storeRoom, today, type UsageEvent } from "./storage";
import { analyseRoom, visionAdapter, type ModelRunner } from "./vision";

export class StudioError extends Error {
  constructor(public code: string, public status: number, message: string) { super(message); }
}

export const studioUnavailable = () => new StudioError("unavailable", 503, "Room styling is temporarily unavailable.");
type Settings = ReturnType<typeof studioSettings>;
type Dependencies = {
  database: D1Database; config: Settings; run: ModelRunner; demo: boolean;
  getRugs: () => Promise<{ products: ShopProduct[]; designs: EnrichedRug[] }>;
};

function providerStatus(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const code = String(record(error)?.code ?? "");
  if (code === "3036" || /(?:neurons|\bquota\b|\b3036\b|free allocation)/i.test(message)) return "quota";
  if (code === "3007" || message === "vision_timeout" || /\b3007\b/.test(message)) return "timeout";
  return "error";
}

export async function studioResult(deps: Dependencies, visitor: string, input: { technique: Technique; photo: Uint8Array } | {
  technique: Technique; analysisId: string;
}, usage: UsageEvent): Promise<StudioResult> {
  const { config, database } = deps;
  if (!config.model || !config.cacheSecret) throw studioUnavailable();
  const version = [roomSchemaVersion, roomPromptVersion, config.prompt, preprocessingVersion, config.resolution, config.model, config.modelVersion].join("|");
  const session = await keyedHash(config.cacheSecret, version + "|" + visitor);
  let profile: RoomProfile;
  let analysisId: string;
  if ("analysisId" in input) {
    const stored = cachedRoom(await cacheById(database, input.analysisId, session));
    if (!stored) throw new StudioError("expired", 410, "This room session expired. Select your photo again to start a new one.");
    ({ profile, analysisId } = stored);
    usage.cacheHit = true;
  } else {
    const hash = bytesToBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(input.photo))));
    const key = await keyedHash(config.cacheSecret, session + "|" + hash);
    const stored = cachedRoom(await cacheByKey(database, key));
    if (stored) {
      ({ profile, analysisId } = stored);
      usage.cacheHit = true;
    } else {
      analysisId = crypto.randomUUID();
      if (!await claimRoom(database, key, session, analysisId, config.ttl)) {
        throw new StudioError("pending", 409, "Studio is already looking at this photo. Try again in a moment.");
      }
      const day = today();
      if (!deps.demo && !await reserveBudget(database, day, config.reserve, config.budget)) {
        await releaseRoom(database, key, analysisId);
        throw new StudioError("quota", 503, "Studio has reached today’s room styling limit.");
      }

      let analysed;
      const started = Date.now();
      usage.called = true;
      usage.neurons = deps.demo ? 0 : config.reserve;
      try {
        const image = "data:image/jpeg;base64," + Buffer.from(input.photo.buffer, input.photo.byteOffset, input.photo.byteLength).toString("base64");
        analysed = await analyseRoom(visionAdapter(config.model, deps.run), image, config.timeout, config.prompt);
      } catch (error) {
        const provider = providerStatus(error);
        if (provider === "quota") throw new StudioError("provider_quota", 503, "Studio has reached today’s room styling limit.");
        if (provider === "timeout") throw new StudioError("timeout", 503, "Studio is taking longer than usual. Please try again shortly.");
        throw new StudioError("vision_error", 503, "Studio couldn’t analyse this photo right now.");
      } finally {
        usage.inferenceMs = Date.now() - started;
      }
      usage.input = analysed.usage.input;
      usage.output = analysed.usage.output;
      if (!deps.demo && (usage.input !== null || usage.output !== null)) {
        // If telemetry is partial, never return part of the conservative reserve.
        const charged = usage.input === null || usage.output === null ? Math.max(config.reserve, analysed.usage.neurons) : analysed.usage.neurons;
        await settleBudget(database, day, charged - config.reserve);
        usage.neurons = charged;
      }
      if (!analysed.profile) throw new StudioError("malformed", 503, "Studio couldn’t read the room clearly. Try a wider, brighter photo.");
      profile = analysed.profile;
      await storeRoom(database, key, analysisId, profile);
    }
  }

  if (profile.room_type === "unrelated" || (profile.room_type === "unknown" && !profile.furniture_colour && !profile.floor_colour && !profile.wall_colour)) {
    throw new StudioError("room_unclear", 422, "Choose a room photo that shows the floor and some furniture.");
  }
  const { products, designs } = await deps.getRugs();
  const { recommendations } = rankRoom(profile, products, designs, input.technique, config.ranking);
  usage.outcome = recommendations.length ? "recommended" : "no_match";
  return { analysis_id: analysisId, room_profile: profile, recommendations, ...(deps.demo ? { demo: true as const } : {}) };
}
