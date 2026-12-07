import type { D1Database } from "@/lib/server/d1";
import { bytesToBase64Url, stringToBytes } from "@/lib/server/crypto";
import { metadataVersion, validateDesign, validateRoom, type RoomProfile } from "./schema";
import type { EnrichedRug } from "./ranking";

type StoredRoom = { analysis_id: string; profile_json: string | null };

export const today = () => new Date().toISOString().slice(0, 10);
export const nowSeconds = () => Math.floor(Date.now() / 1000);

export async function keyedHash(secret: string, value: string) {
  const key = await crypto.subtle.importKey("raw", stringToBytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, stringToBytes(value))));
}

export function cachedRoom(row: StoredRoom | null) {
  if (!row?.profile_json) return null;
  try {
    const profile = validateRoom(JSON.parse(row.profile_json));
    return profile ? { analysisId: row.analysis_id, profile } : null;
  } catch { return null; }
}

export function cacheByKey(database: D1Database, key: string) {
  return database.prepare("SELECT analysis_id, profile_json FROM studio_room_cache WHERE cache_key = ? AND expires_at > ?")
    .bind(key, nowSeconds()).first<StoredRoom>();
}

export function cacheById(database: D1Database, analysisId: string, session: string) {
  return database.prepare("SELECT analysis_id, profile_json FROM studio_room_cache WHERE analysis_id = ? AND session_key = ? AND expires_at > ?")
    .bind(analysisId, session, nowSeconds()).first<StoredRoom>();
}

export async function claimRoom(database: D1Database, key: string, session: string, analysisId: string, ttl: number) {
  const now = nowSeconds();
  return database.prepare(`INSERT INTO studio_room_cache (cache_key, analysis_id, session_key, lease_until, expires_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET analysis_id = excluded.analysis_id, profile_json = NULL,
      lease_until = excluded.lease_until, expires_at = excluded.expires_at
    WHERE studio_room_cache.expires_at <= ? OR (studio_room_cache.lease_until <= ? AND studio_room_cache.profile_json IS NULL)
    RETURNING analysis_id`).bind(key, analysisId, session, now + 35, now + ttl, now, now).first<{ analysis_id: string }>();
}

export async function storeRoom(database: D1Database, key: string, analysisId: string, profile: RoomProfile) {
  await database.prepare("UPDATE studio_room_cache SET profile_json = ?, lease_until = 0 WHERE cache_key = ? AND analysis_id = ?")
    .bind(JSON.stringify(profile), key, analysisId).run();
}

export async function releaseRoom(database: D1Database, key: string, analysisId: string) {
  await database.prepare("DELETE FROM studio_room_cache WHERE cache_key = ? AND analysis_id = ?").bind(key, analysisId).run();
}

export async function reserveBudget(database: D1Database, day: string, reserve: number, limit: number) {
  if (reserve > limit) return false;
  const row = await database.prepare(`INSERT INTO studio_budget (day, reserved_neurons) VALUES (?, ?)
    ON CONFLICT(day) DO UPDATE SET reserved_neurons = reserved_neurons + excluded.reserved_neurons
    WHERE reserved_neurons + excluded.reserved_neurons <= ? RETURNING reserved_neurons`).bind(day, reserve, limit).first();
  return Boolean(row);
}

export function settleBudget(database: D1Database, day: string, delta: number) {
  return database.prepare("UPDATE studio_budget SET reserved_neurons = MAX(0, reserved_neurons + ?) WHERE day = ?").bind(delta, day).run();
}

export async function loadRugDesigns(database: D1Database): Promise<EnrichedRug[]> {
  const { results } = await database.prepare(`SELECT d.sku, d.image_url, d.design_json, (m.sku IS NOT NULL) AS made_to_order
    FROM studio_rug_designs d LEFT JOIN studio_made_to_order m ON m.sku = d.sku WHERE d.schema_version = ?`)
    .bind(metadataVersion).all<{ sku: string; image_url: string; design_json: string; made_to_order: number }>();
  return results.map((row) => ({
    sku: row.sku, image: row.image_url, design: validateDesign(JSON.parse(row.design_json)), madeToOrder: row.made_to_order === 1,
  }));
}

export type UsageEvent = {
  day: string; model: string; outcome: string; cacheHit: boolean; called: boolean; input: number | null; output: number | null;
  neurons: number; inferenceMs: number | null; responseMs: number;
};

export async function writeUsage(database: D1Database, event: UsageEvent) {
  await database.batch([
    database.prepare(`INSERT INTO studio_usage (day, model, outcome, cache_hit, called, input_tokens, output_tokens, estimated_neurons, inference_ms, response_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(event.day, event.model, event.outcome, Number(event.cacheHit), Number(event.called),
      event.input, event.output, event.neurons, event.inferenceMs, event.responseMs),
    database.prepare(`DELETE FROM studio_room_cache WHERE expires_at <= ?`).bind(nowSeconds()),
  ]);
}

export async function getUsage(database: D1Database, budget: number) {
  const day = today();
  const [totals, reserved, latency] = await Promise.all([
    database.prepare(`SELECT COUNT(*) AS requests, COALESCE(SUM(cache_hit), 0) AS cache_hits, COALESCE(SUM(called), 0) AS model_calls,
      COALESCE(SUM(input_tokens), 0) AS reported_input_tokens, COALESCE(SUM(output_tokens), 0) AS reported_output_tokens,
      COALESCE(SUM(estimated_neurons), 0) AS estimated_neurons, COALESCE(SUM(outcome = 'recommended'), 0) AS recommendation_requests,
      COALESCE(SUM(called = 1 AND outcome IN ('vision_error','malformed','timeout','provider_quota')), 0) AS failed_inferences
      FROM studio_usage WHERE day = ?`).bind(day).first<{ requests: number; cache_hits: number }>(),
    database.prepare("SELECT reserved_neurons FROM studio_budget WHERE day = ?").bind(day).first<{ reserved_neurons: number }>(),
    database.prepare(`WITH times AS (
      SELECT 'response' AS kind, response_ms AS ms FROM studio_usage WHERE day = ?
      UNION ALL
      SELECT 'inference', inference_ms FROM studio_usage WHERE day = ? AND inference_ms IS NOT NULL
    ), ordered AS (
      SELECT kind, ms, ROW_NUMBER() OVER (PARTITION BY kind ORDER BY ms) AS position,
        COUNT(*) OVER (PARTITION BY kind) AS sample_count FROM times
    )
    SELECT
      MAX(CASE WHEN kind = 'response' AND position = (sample_count + 1) / 2 THEN ms END) AS response_p50_ms,
      MAX(CASE WHEN kind = 'response' AND position = (95 * sample_count + 99) / 100 THEN ms END) AS response_p95_ms,
      MAX(CASE WHEN kind = 'inference' AND position = (sample_count + 1) / 2 THEN ms END) AS inference_p50_ms,
      MAX(CASE WHEN kind = 'inference' AND position = (95 * sample_count + 99) / 100 THEN ms END) AS inference_p95_ms
    FROM ordered`).bind(day, day).first(),
  ]);
  return {
    utc_day: day, ...totals, cache_hit_rate: totals?.requests ? totals.cache_hits / totals.requests : null,
    estimated_remaining_neurons: Math.max(0, budget - (reserved?.reserved_neurons ?? 0)),
    ...(latency ?? {}),
    actual_account_neurons: null,
  };
}

export async function pruneUsage(database: D1Database) {
  await database.batch([
    database.prepare("DELETE FROM studio_usage WHERE day < DATE('now', '-14 days')"),
    database.prepare("DELETE FROM studio_budget WHERE day < DATE('now', '-14 days')"),
  ]);
}
