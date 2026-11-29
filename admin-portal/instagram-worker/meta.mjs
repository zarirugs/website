import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { indiaDay, indiaWeek, weeklyLimit } from "./calendar.mjs";

export class MetaError extends Error {
  constructor(message, { authentication = false, transient = false } = {}) {
    super(message);
    this.authentication = authentication;
    this.transient = transient;
  }
}

export async function requestMeta(env, token, path, fields, data) {
  const base = env.INSTAGRAM_GRAPH_VERSION || "v26.0";
  const url = new URL(`https://graph.instagram.com/${base}/${path}`);
  for (const [key, value] of Object.entries(fields ?? {})) url.searchParams.set(key, value);
  return decodeResponse(await fetch(url, {
    method: data ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}` },
    body: data ? new URLSearchParams({ ...data, access_token: token }) : undefined,
    signal: AbortSignal.timeout(12000),
    redirect: "manual",
  }));
}

async function decodeResponse(response) {
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || result.error) {
    const code = result?.error?.code;
    const authentication = [102, 190].includes(code) || response.status === 401;
    throw new MetaError(
      authentication ? "Instagram rejected the access token. Reconnect the account to resume publishing." :
        `Instagram returned HTTP ${response.status}${Number.isInteger(code) ? ` (Meta code ${code})` : ""}.`,
      { authentication, transient: Boolean(result?.error?.is_transient) || response.status === 429 || response.status >= 500 },
    );
  }
  return result;
}

async function tokenKey(env) {
  return crypto.subtle.importKey("raw", Buffer.from(env.INSTAGRAM_TOKEN_KEY, "base64"), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function currentToken(env, state) {
  if (!state.token_cipher) return env.INSTAGRAM_ACCESS_TOKEN;
  const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(state.token_iv, "base64") },
    await tokenKey(env), Buffer.from(state.token_cipher, "base64"));
  return new TextDecoder().decode(bytes);
}

export async function renewToken(env, token, now) {
  const url = new URL("https://graph.instagram.com/refresh_access_token");
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", token);
  const { access_token: updated, expires_in: lifetime } = await decodeResponse(
    await fetch(url, { signal: AbortSignal.timeout(12000), redirect: "manual" }),
  );
  if (typeof updated !== "string" || !updated || !Number.isFinite(lifetime) || lifetime <= 0) {
    throw new MetaError("Instagram did not return a usable renewed token.");
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await tokenKey(env), new TextEncoder().encode(updated));
  const expiry = now + lifetime * 1000;
  const refresh = now + Math.min(30 * 86400000, lifetime * 500);
  await env.ZARI_DB.prepare("UPDATE instagram_publisher SET token_cipher=?, token_iv=?, expires_at=?, refresh_at=? WHERE id=1")
    .bind(Buffer.from(cipher).toString("base64"), Buffer.from(iv).toString("base64"), new Date(expiry).toISOString(), refresh).run();
  return updated;
}

export async function checkAccount(env, token) {
  if (!env.INSTAGRAM_ACCOUNT_ID || !token) throw new MetaError("Instagram credentials are missing.", { authentication: true });
  const result = await requestMeta(env, token, "me", { fields: "id,username", access_token: token });
  if (String(result.id) !== env.INSTAGRAM_ACCOUNT_ID || result.username?.toLowerCase() !== "zarirugs") {
    throw new MetaError("The access token belongs to a different Instagram account.", { authentication: true });
  }
}

export async function publishingLimit(env, token, nowIso) {
  const { start, end } = indiaWeek(nowIso);
  const today = indiaDay(nowIso);
  let after;
  let count = 0;
  let postedToday = false;
  for (let page = 0; page < 5; page += 1) {
    const result = await requestMeta(env, token, `${env.INSTAGRAM_ACCOUNT_ID}/media`, {
      fields: "id,timestamp,media_product_type", limit: "100", ...(after ? { after } : {}),
    });
    if (!Array.isArray(result.data)) throw new MetaError("Instagram’s feed history is unavailable.");
    for (const entry of result.data) {
      const time = Date.parse(entry.timestamp);
      if (!Number.isFinite(time)) throw new MetaError("Instagram returned a post with an unreadable timestamp.");
      if (entry.media_product_type === "STORY") continue;
      if (time >= start && time < end) count += 1;
      if (indiaDay(entry.timestamp) === today) postedToday = true;
    }
    if (count >= weeklyLimit) return "Four posts have already been published this India calendar week.";
    if (postedToday) return "An Instagram post has already been published today.";
    if (!result.paging?.next || (result.data.length && result.data.every((entry) => Date.parse(entry.timestamp) < start))) {
      return null;
    }
    const next = result.paging?.cursors?.after;
    if (!next || next === after) break;
    after = next;
  }
  throw new MetaError("Instagram’s feed history could not be fully verified.");
}

export async function verifyMedia(post) {
  const hashRequired = post.media_sha256 && !post.media_etag;
  const response = await fetch(post.media_url, {
    method: hashRequired ? "GET" : "HEAD",
    signal: AbortSignal.timeout(18000),
    redirect: "manual",
  });
  const type = response.headers.get("content-type")?.split(";")[0];
  const expected = post.media_type === "REELS" ? "video/mp4" : "image/jpeg";
  if (!response.ok || type !== expected) {
    await response.body?.cancel();
    throw new MetaError(`The approved media is unavailable or is not served as ${expected}.`);
  }
  if (post.media_etag && response.headers.get("etag") !== post.media_etag) {
    throw new MetaError("The public media differs from the approved file.");
  }
  if (!hashRequired) return;
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 50 * 1024 * 1024) throw new MetaError("The public media exceeds the approved file size limit.");
    hash.update(chunk);
  }
  if (hash.digest("hex") !== post.media_sha256) throw new MetaError("The public media differs from the approved file.");
}
