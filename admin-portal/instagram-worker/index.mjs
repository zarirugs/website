import { tickFacebook } from "./facebook.mjs";
import { createHash } from "node:crypto";
import { checkAccount, currentToken, MetaError, publishingLimit, renewToken, requestMeta, verifyMedia } from "./meta.mjs";

const minute = 60000;
const day = 24 * 60 * minute;
const timestamp = (time = Date.now()) => new Date(time).toISOString();

function event(db, postId, status, message = null) {
  return db.prepare("INSERT INTO instagram_activity(post_id,state,message,happened_at) VALUES(?,?,?,?)")
    .bind(postId, status, message, timestamp());
}

async function outcome(db, post, state, message, next = 0) {
  await db.batch([
    db.prepare("UPDATE instagram_posts SET state=?, last_error=?, next_attempt=?, retry_requested=NULL WHERE id=?")
      .bind(state, message, next, post.id),
    event(db, post.id, state, message),
  ]);
}

async function published(db, post, mediaId) {
  await db.batch([
    db.prepare("UPDATE instagram_posts SET state='published', published_at=?, media_id=?, last_error=NULL, next_attempt=0, retry_requested=NULL WHERE id=?")
      .bind(timestamp(), mediaId ?? null, post.id),
    event(db, post.id, "published"),
  ]);
}

function safeError(error) {
  if (error instanceof MetaError) return error.message;
  if (error?.name === "TimeoutError" || error?.name === "AbortError") return "Instagram or the media host took too long to respond.";
  return "Could not complete the publishing step. Check the Worker logs.";
}

async function publishPost(env, token, post) {
  const db = env.ZARI_DB;
  let container = post.container_id;
  if (container) {
    const { status_code: status } = await requestMeta(env, token, container, { fields: "status_code" });
    if (status === "PUBLISHED") return published(db, post, null);
    if (status === "ERROR" || status === "EXPIRED") {
      if (post.publish_requested_at) {
        return outcome(db, post, "failed", "Instagram could not confirm an earlier publish request. Check the Instagram feed before retrying.");
      }
      await db.prepare("UPDATE instagram_posts SET container_id=NULL WHERE id=?").bind(post.id).run();
      return outcome(db, post, "failed", `Instagram’s media container is ${status.toLowerCase()}. Retry to prepare a new container.`);
    }
    if (status !== "FINISHED") {
      await db.prepare("UPDATE instagram_posts SET next_attempt=? WHERE id=?").bind(Date.now() + minute, post.id).run();
      return;
    }
  }

  const limit = await publishingLimit(env, token, timestamp());
  if (limit) return outcome(db, post, "deferred", limit, Date.now() + 60 * minute);
  if (!container) {
    await verifyMedia(post);
    const data = { caption: post.caption };
    if (post.media_type === "REELS") Object.assign(data, { media_type: "REELS", video_url: post.media_url, share_to_feed: "true" });
    else data.image_url = post.media_url;
    const created = await requestMeta(env, token, `${env.INSTAGRAM_ACCOUNT_ID}/media`, null, data);
    if (!created.id) throw new Error("Instagram did not return a container ID.");
    container = String(created.id);
    await db.batch([
      db.prepare("UPDATE instagram_posts SET container_id=?, next_attempt=? WHERE id=?")
        .bind(container, Date.now() + minute, post.id),
      event(db, post.id, "processing"),
    ]);
    return;
  }

  // Commit the intent before calling Meta. An ambiguous retry always checks this same container.
  await db.prepare("UPDATE instagram_posts SET publish_requested_at=COALESCE(publish_requested_at,?) WHERE id=?")
    .bind(timestamp(), post.id).run();
  const result = await requestMeta(env, token, `${env.INSTAGRAM_ACCOUNT_ID}/media_publish`, null, { creation_id: container });
  if (!result.id) throw new Error("Instagram did not confirm the new media ID.");
  await published(db, post, String(result.id));
}

async function runWithLease(env, state, now) {
  const db = env.ZARI_DB;
  const seed = env.INSTAGRAM_ACCESS_TOKEN;
  const seedHash = seed ? createHash("sha256").update(seed).digest("hex") : null;
  if (seedHash && seedHash !== state.seed_hash) {
    await db.prepare(`UPDATE instagram_publisher SET seed_hash=?, token_cipher=NULL, token_iv=NULL,
      expires_at=NULL, check_requested=1, refresh_at=? WHERE id=1`).bind(seedHash, now + 2 * day).run();
    state = { ...state, token_cipher: null, expires_at: null, check_requested: 1, refresh_at: now + 2 * day };
  }

  if (state.check_requested || (state.enabled && state.refresh_at && state.refresh_at <= now && state.connection !== "failed")) {
    try {
      let token = await currentToken(env, state);
      if (!state.check_requested) token = await renewToken(env, token, now);
      await checkAccount(env, token);
      await db.batch([
        db.prepare("UPDATE instagram_publisher SET connection='connected', connection_error=NULL, check_requested=0, checked_at=? WHERE id=1")
          .bind(timestamp(now)),
        event(db, null, state.check_requested ? "connected" : "renewed"),
      ]);
    } catch (error) {
      const message = safeError(error);
      await db.batch([
        db.prepare("UPDATE instagram_publisher SET connection=?, connection_error=?, check_requested=0, checked_at=?, refresh_at=? WHERE id=1")
          .bind(error instanceof MetaError && error.authentication ? "failed" : "warning", message, timestamp(now), now + 60 * minute),
        event(db, null, "failed", message),
      ]);
      console.warn(JSON.stringify({ event: "instagram_connection_error", name: error?.name, message }));
    }
    return;
  }
  if (!state.enabled || state.connection === "failed") return;

  const post = await db.prepare(`SELECT * FROM instagram_posts
    WHERE platform='instagram' AND state IN ('scheduled','processing','deferred') AND publish_at<=? AND next_attempt<=?
    ORDER BY CASE WHEN container_id IS NULL THEN 1 ELSE 0 END, retry_requested IS NULL, retry_requested, publish_at, id LIMIT 1`)
    .bind(timestamp(now), now).first();
  if (!post) return;

  await db.prepare("UPDATE instagram_posts SET state='processing', attempts=attempts+1 WHERE id=?").bind(post.id).run();
  try {
    const token = await currentToken(env, state);
    await publishPost(env, token, post);
  } catch (error) {
    const message = safeError(error);
    const auth = error instanceof MetaError && error.authentication;
    if (auth) {
      await db.prepare("UPDATE instagram_publisher SET connection='failed', connection_error=?, checked_at=? WHERE id=1")
        .bind(message, timestamp(now)).run();
    }
    const retry = !auth && post.attempts < 8 && ((error instanceof MetaError && error.transient) ||
      ["TimeoutError", "AbortError", "TypeError"].includes(error?.name));
    await outcome(db, post, retry ? "deferred" : "failed", message, retry ? now + 5 * minute : 0);
    console.warn(JSON.stringify({ event: "instagram_publish_error", postId: post.id, name: error?.name, message }));
  }
}

export async function tick(env, now = Date.now()) {
  const db = env.ZARI_DB;
  const lease = crypto.randomUUID();
  const state = await db.prepare(`UPDATE instagram_publisher SET lease_id=?, lease_until=?, last_tick=?
    WHERE id=1 AND lease_until<=? RETURNING *`)
    .bind(lease, now + 5 * minute, timestamp(now), now).first();
  if (!state) return;

  try {
    await runWithLease(env, state, now);
  } finally {
    await db.prepare("UPDATE instagram_publisher SET lease_id=NULL, lease_until=0 WHERE id=1 AND lease_id=?")
      .bind(lease).run();
  }
}

const worker = {
  async scheduled(_event, env) {
    const results = await Promise.allSettled([tick(env), tickFacebook(env)]);
    for (const [index, result] of results.entries()) {
      if (result.status === "rejected") console.error(JSON.stringify({
        event: index === 0 ? "instagram_tick_error" : "facebook_tick_error", name: result.reason?.name,
      }));
    }
    if (results.some((result) => result.status === "rejected")) throw new Error("A social publishing check failed.");
  },
  fetch() {
    return new Response(null, { status: 404 });
  },
};

export default worker;
