import { createHash } from "node:crypto";
import { verifyMedia } from "./meta.mjs";

const minute = 60_000;
const dateTime = (ms = Date.now()) => new Date(ms).toISOString();
const idPattern = /^\d+$/;
const versionPattern = /^v\d+\.\d+$/;
const dueStates = "('scheduled','processing','deferred')";

class FacebookError extends Error {
  constructor(message, { auth = false, transient = false, rejected = false } = {}) {
    super(message);
    this.auth = auth;
    this.transient = transient;
    this.rejected = rejected;
  }
}

function options(env) {
  const version = env.FACEBOOK_GRAPH_VERSION || "v27.0";
  const page = env.FACEBOOK_PAGE_ID;
  const token = env.FACEBOOK_PAGE_ACCESS_TOKEN;
  if (!idPattern.test(page ?? "") || !token || !versionPattern.test(version)) return null;
  return { version, page, token };
}

async function request(config, url, init) {
  const response = await fetch(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `OAuth ${config.token}`, ...init?.headers },
  });
  const body = await response.json().catch(() => null);
  if (response.ok && body && !body.error) return body;
  const code = body?.error?.code;
  const auth = [10, 102, 190, 200, 294].includes(code) || response.status === 401 || response.status === 403;
  const transient = Boolean(body?.error?.is_transient) || response.status === 429 || response.status >= 500;
  throw new FacebookError(auth ? "Facebook denied Page access. Check the Page permissions and token."
    : `Facebook returned HTTP ${response.status}${Number.isInteger(code) ? ` (Meta code ${code})` : ""}.`,
  { auth, transient, rejected: Boolean(body?.error && !transient && response.status >= 400 && response.status < 500) });
}

function graph(config, path, { fields, limit, data } = {}) {
  const url = new URL(`https://graph.facebook.com/${config.version}/${path}`);
  if (fields) url.searchParams.set("fields", fields);
  if (limit) url.searchParams.set("limit", String(limit));
  return request(config, url, {
    headers: { Authorization: `Bearer ${config.token}` },
    ...(data ? { method: "POST", body: new URLSearchParams(data) } : {}),
  });
}

function safeMessage(error) {
  if (error instanceof FacebookError) return error.message;
  if (error?.name === "MetaError") return error.message;
  return "The Facebook request did not complete. Check publishing activity before retrying.";
}

function activity(db, id, state, message = null) {
  return db.prepare("INSERT INTO instagram_activity (post_id,state,message,happened_at) VALUES (?,?,?,?)")
    .bind(id, state, message, dateTime());
}

async function finish(db, post, state, { message = null, next = 0, id = null } = {}) {
  await db.batch([
    db.prepare(`UPDATE instagram_posts SET state=?,last_error=?,next_attempt=?,retry_requested=NULL,media_id=COALESCE(?,media_id),
      published_at=CASE WHEN ?='published' THEN ? ELSE published_at END WHERE id=? AND platform='facebook'`)
      .bind(state, message, next, id, state, dateTime(), post.id),
    activity(db, post.id, state, message),
  ]);
}

async function submit(db, post, action) {
  await db.prepare("UPDATE instagram_posts SET publish_requested_at=? WHERE id=? AND platform='facebook'")
    .bind(dateTime(), post.id).run();
  try {
    return await action();
  } catch (error) {
    if (error instanceof FacebookError && error.rejected) {
      await db.prepare("UPDATE instagram_posts SET publish_requested_at=NULL WHERE id=? AND platform='facebook'").bind(post.id).run();
    }
    throw error;
  }
}

const photoUncertain = "Facebook did not confirm the photo. Check the Page feed before scheduling it again.";

async function publishPhoto(db, config, post) {
  if (post.publish_requested_at) return finish(db, post, "failed", { message: photoUncertain });
  await verifyMedia(post);
  const result = await submit(db, post, () => graph(config, `${config.page}/photos`, {
    data: { url: post.media_url, caption: post.caption, published: "true" },
  }));
  const id = String(result.post_id ?? result.id ?? "");
  if (!/^\d+(?:_\d+)?$/.test(id)) return finish(db, post, "failed", { message: photoUncertain });
  return finish(db, post, "published", { id });
}

async function confirmReel(db, config, post, now) {
  const { status } = await graph(config, post.container_id, { fields: "status" });
  if (status?.publishing_phase?.publish_status === "published") {
    return finish(db, post, "published", { id: post.container_id });
  }
  if (status?.publishing_phase?.status === "error" || status?.processing_phase?.status === "error" ||
      ["error", "expired", "upload_failed"].includes(status?.video_status)) {
    return finish(db, post, "failed", { message: "Facebook reported a Reel processing error. Check the Page before scheduling it again." });
  }
  if (now - Date.parse(post.publish_requested_at) >= 60 * minute) {
    return finish(db, post, "failed", { message: "Facebook has not confirmed publication. Retry to check the same Reel." });
  }
  await db.prepare("UPDATE instagram_posts SET next_attempt=? WHERE id=? AND platform='facebook'").bind(now + minute, post.id).run();
}

async function publishReel(db, config, post, now) {
  if (post.publish_requested_at) {
    if (!idPattern.test(post.container_id ?? "")) {
      return finish(db, post, "failed", { message: "The submitted Reel ID is missing. Check the Page before scheduling it again." });
    }
    return confirmReel(db, config, post, now);
  }
  let video = post.container_id;
  if (!idPattern.test(video ?? "")) {
    await verifyMedia(post);
    const start = await graph(config, `${config.page}/video_reels`, { data: { upload_phase: "start" } });
    video = String(start.video_id ?? "");
    if (!idPattern.test(video)) throw new FacebookError("Facebook did not return a Reel ID.");
    await db.prepare("UPDATE instagram_posts SET container_id=? WHERE id=? AND platform='facebook'").bind(video, post.id).run();
  }
  if (!post.facebook_upload_complete) {
    const { status } = await graph(config, video, { fields: "status" });
    const uploadStatus = status?.uploading_phase?.status;
    if (!(["complete", "completed"].includes(uploadStatus) || ["upload_complete", "ready"].includes(status?.video_status))) {
      const upload = await request(config, `https://rupload.facebook.com/video-upload/${config.version}/${video}`, {
        method: "POST", headers: { file_url: post.media_url },
      });
      if (upload.success !== true) throw new FacebookError("Facebook did not confirm the Reel upload.", { transient: true });
    }
    await db.prepare("UPDATE instagram_posts SET facebook_upload_complete=1 WHERE id=? AND platform='facebook'").bind(post.id).run();
  }
  const due = Date.parse(post.publish_at);
  if (due > now) {
    await db.prepare("UPDATE instagram_posts SET next_attempt=? WHERE id=? AND platform='facebook'").bind(due, post.id).run();
    return;
  }
  const result = await submit(db, post, () => graph(config, `${config.page}/video_reels`, {
    data: { upload_phase: "finish", video_id: video, video_state: "PUBLISHED", description: post.caption,
      title: post.title, is_ai_generated: post.facebook_ai_generated ? "true" : "false" },
  }));
  if (result.success !== true) throw new FacebookError("Facebook did not confirm the Reel request.", { transient: true });
  await confirmReel(db, config, { ...post, container_id: video, publish_requested_at: dateTime(now) }, now);
}

async function checkConnection(db, config, credentialHash, now) {
  const at = dateTime(now);
  try {
    const account = await graph(config, "me", { fields: "id,name" });
    if (String(account.id) !== config.page) throw new FacebookError("The token belongs to a different Facebook account.", { auth: true });
    await graph(config, `${config.page}/published_posts`, { fields: "id", limit: 1 });
    await db.prepare(`UPDATE facebook_publisher SET connection='connected',connection_error=NULL,page_name=?,
      checked_at=?,credential_hash=?,check_requested=0 WHERE id=1`).bind(account.name ?? null, at, credentialHash).run();
    return true;
  } catch (error) {
    await db.prepare(`UPDATE facebook_publisher SET connection='failed',connection_error=?,page_name=NULL,
      checked_at=?,credential_hash=?,check_requested=0 WHERE id=1`).bind(safeMessage(error), at, credentialHash).run();
    return false;
  }
}

export async function tickFacebook(env, now = Date.now()) {
  const config = options(env);
  const db = env.ZARI_DB;
  if (!config) {
    await db.prepare(`UPDATE facebook_publisher SET connection='pending',connection_error=NULL,page_name=NULL,checked_at=NULL,credential_hash=NULL,check_requested=0
      WHERE id=1 AND (check_requested=1 OR connection<>'pending')`).run();
    return;
  }
  const credentialHash = createHash("sha256").update(JSON.stringify([config.page, config.token, config.version])).digest("hex");
  const lease = crypto.randomUUID();
  const runtime = await db.prepare(`UPDATE facebook_publisher SET lease_id=?,lease_until=?,last_tick=?
    WHERE id=1 AND lease_until<=? RETURNING connection,checked_at,check_requested,credential_hash`)
    .bind(lease, now + 5 * minute, dateTime(now), now).first();
  if (!runtime) return;
  try {
    const needsCheck = runtime.check_requested || credentialHash !== runtime.credential_hash ||
      !runtime.checked_at || now - Date.parse(runtime.checked_at) >= 15 * minute;
    if (needsCheck ? !await checkConnection(db, config, credentialHash, now) : runtime.connection !== "connected") return;
    const post = await db.prepare(`SELECT * FROM instagram_posts WHERE platform='facebook' AND state IN ${dueStates}
      AND next_attempt<=? AND (publish_at<=? OR (media_type='REELS' AND publish_at<=?))
      ORDER BY CASE WHEN publish_at<=? THEN 0 ELSE 1 END, publish_at,id LIMIT 1`)
      .bind(now, dateTime(now), dateTime(now + 5 * minute), dateTime(now)).first();
    if (!post) return;
    await db.prepare("UPDATE instagram_posts SET state='processing',attempts=attempts+1 WHERE id=? AND platform='facebook'").bind(post.id).run();
    try {
      if (post.media_type === "REELS") await publishReel(db, config, post, now);
      else await publishPhoto(db, config, post);
    } catch (error) {
      const message = safeMessage(error);
      if (error instanceof FacebookError && error.auth) {
        await db.prepare("UPDATE facebook_publisher SET connection='failed',connection_error=?,checked_at=? WHERE id=1")
          .bind(message, dateTime(now)).run();
      }
      const { publish_requested_at: requested } = await db.prepare("SELECT publish_requested_at FROM instagram_posts WHERE id=?").bind(post.id).first();
      if (requested && post.media_type === "IMAGE") await finish(db, post, "failed", { message: photoUncertain });
      else {
        const canRetry = post.attempts < 7 && !(error instanceof FacebookError && error.auth) &&
          (error?.transient || ["TypeError", "TimeoutError", "AbortError"].includes(error?.name));
        await finish(db, post, canRetry ? "deferred" : "failed", { message, next: canRetry ? now + 2 * minute : 0 });
      }
    }
  } finally {
    await db.prepare("UPDATE facebook_publisher SET lease_id=NULL,lease_until=0 WHERE id=1 AND lease_id=?").bind(lease).run();
  }
}
