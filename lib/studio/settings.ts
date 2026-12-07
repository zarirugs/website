import { resolutions } from "./image.ts";
import { defaultRanking, defaultWeights, type RankingOptions } from "./ranking.ts";
import { record } from "./schema.ts";
import { defaultModel, models, type Model } from "./vision.ts";

export type StudioVariables = {
  STUDIO_ENABLED?: string; STUDIO_MODEL?: string; STUDIO_MODEL_VERSION?: string;
  STUDIO_IMAGE_EDGE?: string; STUDIO_CACHE_SECONDS?: string; STUDIO_DAILY_NEURONS?: string;
  STUDIO_RESERVE_NEURONS?: string; STUDIO_WEIGHTS?: string; STUDIO_MIN_SCORE?: string; STUDIO_DIVERSITY?: string;
  STUDIO_PROMPT?: string; STUDIO_TIMEOUT_MS?: string; STUDIO_TURNSTILE_SITE_KEY?: string;
  STUDIO_TURNSTILE_SECRET?: string; STUDIO_CACHE_SECRET?: string;
};

function bounded(value: string | undefined, fallback: number, minimum: number, maximum: number) {
  const number = value?.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number : fallback;
}

export function studioSettings(env: StudioVariables) {
  const configuredModel = env.STUDIO_MODEL || defaultModel;
  const model = Object.hasOwn(models, configuredModel) ? configuredModel as Model : null;
  const resolution = resolutions.find((edge) => String(edge) === env.STUDIO_IMAGE_EDGE) ?? 768;
  let configuredWeights: Record<string, unknown> | null = null;
  try { configuredWeights = record(JSON.parse(env.STUDIO_WEIGHTS || "null")); } catch { /* Use default weights. */ }
  const weights = { ...defaultWeights };
  for (const key of Object.keys(defaultWeights) as (keyof typeof weights)[]) {
    const configured = configuredWeights?.[key];
    if (typeof configured === "number" && configured >= 0 && configured <= 100) weights[key] = configured;
  }
  const ranking: RankingOptions = {
    weights: Object.values(weights).some(Boolean) ? weights : defaultWeights,
    minimum: bounded(env.STUDIO_MIN_SCORE, defaultRanking.minimum, 0, 1),
    diversity: bounded(env.STUDIO_DIVERSITY, defaultRanking.diversity, 0, 1),
  };
  return {
    enabled: env.STUDIO_ENABLED === "1", model, modelVersion: env.STUDIO_MODEL_VERSION || "1", resolution, ranking,
    prompt: env.STUDIO_PROMPT === "full" ? "full" as const : "compact" as const,
    ttl: Math.floor(bounded(env.STUDIO_CACHE_SECONDS, 3600, 300, 86400)),
    timeout: Math.floor(bounded(env.STUDIO_TIMEOUT_MS, 8500, 1000, 20_000)),
    budget: Math.floor(bounded(env.STUDIO_DAILY_NEURONS, 8000, 0, 8000)),
    reserve: Math.ceil(bounded(env.STUDIO_RESERVE_NEURONS, model ? models[model].reserve : 100, 5, 8000)),
    siteKey: env.STUDIO_TURNSTILE_SITE_KEY, turnstileSecret: env.STUDIO_TURNSTILE_SECRET,
    cacheSecret: env.STUDIO_CACHE_SECRET,
  };
}
