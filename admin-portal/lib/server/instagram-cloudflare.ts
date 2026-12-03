import "server-only";

import type { D1Database } from "./d1";
import { indiaWeek, trendLimit, weeklyLimit } from "../../instagram-worker/calendar.mjs";
import type { PostStatus } from "./instagram";

type State = "scheduled" | "processing" | "failed" | "published" | "native" | "archived" | "deferred";
type PostRow = {
  id: string;
  title: string;
  caption: string;
  media_type: string;
  media_url: string;
  category: string | null;
  publish_at: string;
  state: State;
  last_error: string | null;
  published_at: string | null;
  publish_requested_at: string | null;
  cancelled_at: string | null;
};
type Runtime = {
  enabled: number;
  connection: string;
  connection_error: string | null;
  checked_at: string | null;
  last_tick: string | null;
  expires_at: string | null;
};
type Activity = { id: number; title: string | null; state: string; message: string | null; happened_at: string };

export class InstagramScheduleError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

export async function getInstagramRuntime(database: D1Database) {
  return database.prepare("SELECT enabled, connection, connection_error, checked_at, last_tick, expires_at FROM instagram_publisher WHERE id=1")
    .first<Runtime>();
}

function postLabel(post: PostRow): PostStatus {
  const labels: Record<Exclude<State, "scheduled" | "processing">, PostStatus> = {
    failed: "Failed", published: "Published", native: "Instagram app", archived: "Needs rescheduling", deferred: "Deferred",
  };
  if (post.cancelled_at) return "Cancelled";
  if (post.state === "processing") return "Processing";
  if (post.state === "scheduled") return Date.parse(post.publish_at) <= Date.now() ? "Overdue" : "Scheduled";
  return labels[post.state];
}

const editableStates = ["scheduled", "deferred", "failed", "processing"];
// The publisher holds this lease while selecting and processing a post.
const editGuard = `state IN (${editableStates.map((state) => `'${state}'`).join(",")})
  AND publish_requested_at IS NULL AND (SELECT lease_until FROM instagram_publisher WHERE id=1)<=?`;

export async function getCloudflareInstagramDashboard(database: D1Database) {
  const [posts, events] = await Promise.all([
    database.prepare(`SELECT id,title,caption,media_type,media_url,category,publish_at,state,last_error,published_at,publish_requested_at,cancelled_at
      FROM instagram_posts ORDER BY publish_at DESC`).all<PostRow>(),
    database.prepare(`SELECT a.id,p.title,a.state,a.message,a.happened_at FROM instagram_activity a
      LEFT JOIN instagram_posts p ON p.id=a.post_id ORDER BY a.id DESC LIMIT 20`).all<Activity>(),
  ]);
  return {
    posts: posts.results.map((post) => ({
      id: post.id, title: post.title, caption: post.caption, mediaType: post.media_type, mediaUrl: post.media_url,
      contentCategory: post.category ?? undefined, publishAt: post.publish_at, label: postLabel(post),
      lastError: post.last_error, publishedAt: post.published_at,
      canEdit: !post.publish_requested_at && editableStates.includes(post.state),
      canRetry: ["failed", "deferred", "scheduled"].includes(post.state) && Date.parse(post.publish_at) <= Date.now(),
    })),
    events: events.results,
  };
}

function civilTime(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new InstagramScheduleError("Choose a publishing date and time in IST.");
  }
  const time = Date.parse(value + ":00+05:30");
  if (!Number.isFinite(time) || new Date(time + 19800000).toISOString().slice(0, 16) !== value || time <= Date.now()) {
    throw new InstagramScheduleError("Choose a publishing time in the future.");
  }
  return new Date(time).toISOString();
}

function mediaUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 500) return null;
  try {
    const url = new URL(value);
    if (url.origin !== "https://zarirugs.com" || url.search || url.hash || url.username || url.password) return null;
    const asset = /^\/marketing\/instagram\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:mp4|jpe?g)$/i.test(url.pathname);
    const library = /^\/api\/media\/[a-z0-9-]+$/i.test(url.pathname);
    return asset || library ? url.toString() : null;
  } catch {
    return null;
  }
}

const occupied = "state IN ('scheduled','processing','failed','deferred','native','published')";
export async function getInstagramServiceQueue(database: D1Database, title: string | null) {
  const { start } = indiaWeek(new Date().toISOString());
  const posts = await database.prepare(`SELECT id, title, state, category, publish_at AS publishAt,
    published_at AS publishedAt FROM instagram_posts
    WHERE ${occupied} AND (COALESCE(published_at,publish_at)>=? OR title=?)
    ORDER BY COALESCE(published_at,publish_at) DESC`)
    .bind(new Date(start).toISOString(), title).all<{
      id: string; title: string; state: State; category: string | null; publishAt: string; publishedAt: string | null;
    }>();
  return { weeklyLimit, trendLimit, posts: posts.results };
}

const weekCounts = `SELECT COUNT(*) AS total, COUNT(CASE WHEN category='trend' THEN 1 END) AS trends
  FROM instagram_posts WHERE ${occupied} AND id<>?
    AND COALESCE(published_at,publish_at)>=? AND COALESCE(published_at,publish_at)<?`;
const weekCapacityGuard = `EXISTS (SELECT 1 FROM (${weekCounts})
  WHERE total<${weeklyLimit} AND (?<>'trend' OR trends<${trendLimit}))`;

function weekValues(id: string, publishAt: string) {
  const { start, end } = indiaWeek(publishAt);
  return [id, new Date(start).toISOString(), new Date(end).toISOString()];
}

async function weekCapacityError(database: D1Database, id: string, publishAt: string, category: string) {
  const counts = await database.prepare(weekCounts).bind(...weekValues(id, publishAt))
    .first<{ total: number; trends: number }>();
  if (counts && counts.total >= weeklyLimit) {
    return `The selected week already has ${weeklyLimit} posts. Choose a time in another week.`;
  }
  if (category === "trend" && counts && counts.trends >= trendLimit) {
    return `The selected week already has ${trendLimit} trend posts. Choose a time in another week.`;
  }
  return null;
}

function scheduleFields(body: Record<string, unknown>) {
  const publishAt = civilTime(body.publishAt);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const caption = typeof body.caption === "string" ? body.caption.trim() : "";
  const url = mediaUrl(body.mediaUrl);
  const { mediaType, category } = body;
  if (!title || title.length > 120 || !caption || [...caption].length > 2200 || !url ||
      (mediaType !== "IMAGE" && mediaType !== "REELS") || (category !== "education" && category !== "trend")) {
    throw new InstagramScheduleError("Enter a title, a caption up to 2,200 characters, a ZARI media URL, a type and a category.");
  }
  return { publishAt, title, caption, url, mediaType, category };
}

export async function scheduleInstagramPost(database: D1Database, approvedBy: string, body: Record<string, unknown>, requestId?: string) {
  const { publishAt, title, caption, url, mediaType, category } = scheduleFields(body);
  const id = requestId ?? crypto.randomUUID();
  const inserted = await database.prepare(`INSERT INTO instagram_posts
    (id,title,caption,media_url,media_type,category,publish_at,state,approved_by)
    SELECT ?,?,?,?,?,?,?,'scheduled',? WHERE ${weekCapacityGuard}
    ON CONFLICT(id) DO NOTHING RETURNING id`)
    .bind(id, title, caption, url, mediaType, category, publishAt, approvedBy, ...weekValues(id, publishAt), category).first();
  if (!inserted) {
    if (requestId) {
      const existing = await database.prepare(`SELECT title, caption, media_url, media_type, category, publish_at, approved_by, cancelled_at
        FROM instagram_posts WHERE id=?`).bind(id)
        .first<Pick<PostRow, "title" | "caption" | "media_url" | "media_type" | "category" | "publish_at" | "cancelled_at"> & { approved_by: string }>();
      if (existing) {
        if (existing.cancelled_at) throw new InstagramScheduleError("This schedule was cancelled. Use a new request ID to schedule again.", 409);
        if (existing.approved_by === approvedBy && existing.title === title && existing.caption === caption &&
            existing.media_url === url && existing.media_type === mediaType && existing.category === category &&
            existing.publish_at === publishAt) return id;
        throw new InstagramScheduleError("This request ID is already used by another schedule.", 409);
      }
    }
    const message = await weekCapacityError(database, id, publishAt, category);
    throw new InstagramScheduleError(message ?? "The schedule changed. Refresh and try again.", 409);
  }
  return id;
}

async function postForChange(database: D1Database, id: string) {
  const post = await database.prepare("SELECT state, category, publish_requested_at, cancelled_at FROM instagram_posts WHERE id=?")
    .bind(id).first<Pick<PostRow, "state" | "category" | "publish_requested_at" | "cancelled_at">>();
  if (!post) throw new InstagramScheduleError("Post not found.", 404);
  return post;
}

function ensurePostEditable(post: Awaited<ReturnType<typeof postForChange>>) {
  if (post.cancelled_at) throw new InstagramScheduleError("This schedule has already been cancelled.", 409);
  if (post.state === "published") throw new InstagramScheduleError("This post has already been published.", 409);
  if (post.publish_requested_at) {
    throw new InstagramScheduleError("Instagram has received a publish request. Check the publishing activity before making changes.", 409);
  }
  if (!editableStates.includes(post.state)) {
    throw new InstagramScheduleError("This post has no active schedule in ZARI Operations.", 409);
  }
}

const resetPublishingAttempt = "state='scheduled', container_id=NULL, next_attempt=0, retry_requested=NULL, last_error=NULL, attempts=0";

async function reportScheduleConflict(database: D1Database, id: string, publishAt: string, category: string) {
  ensurePostEditable(await postForChange(database, id));
  const message = await weekCapacityError(database, id, publishAt, category);
  throw new InstagramScheduleError(message ?? "The publisher is busy. Try saving again in a moment.", 409);
}

export async function rescheduleInstagramPost(database: D1Database, id: string, value: unknown) {
  const publishAt = civilTime(value);
  const post = await postForChange(database, id);
  ensurePostEditable(post);
  if (!post.category) throw new InstagramScheduleError("Choose a category when editing this post.", 409);
  const updated = await database.prepare(`UPDATE instagram_posts SET publish_at=?, ${resetPublishingAttempt}
    WHERE id=? AND ${editGuard}
    AND ${weekCapacityGuard} RETURNING id`)
    .bind(publishAt, id, Date.now(), ...weekValues(id, publishAt), post.category).first();
  if (!updated) await reportScheduleConflict(database, id, publishAt, post.category);
}

export async function editInstagramPost(database: D1Database, id: string, body: Record<string, unknown>) {
  const { publishAt, title, caption, url, mediaType, category } = scheduleFields(body);
  const updated = await database.prepare(`UPDATE instagram_posts SET
    title=?, caption=?, publish_at=?, category=?,
    media_sha256=CASE WHEN media_url=? AND media_type=? THEN media_sha256 END,
    media_etag=CASE WHEN media_url=? AND media_type=? THEN media_etag END,
    media_url=?, media_type=?, ${resetPublishingAttempt}
    WHERE id=? AND ${editGuard} AND ${weekCapacityGuard} RETURNING id`)
    .bind(title, caption, publishAt, category, url, mediaType, url, mediaType, url, mediaType,
      id, Date.now(), ...weekValues(id, publishAt), category).first();
  if (!updated) await reportScheduleConflict(database, id, publishAt, category);
}

export async function cancelInstagramPost(database: D1Database, id: string) {
  const now = Date.now();
  const updated = await database.prepare(`UPDATE instagram_posts
    SET state='archived', cancelled_at=?, next_attempt=0, retry_requested=NULL, last_error=NULL
    WHERE id=? AND ${editGuard} RETURNING id`).bind(new Date(now).toISOString(), id, now).first();
  if (updated) return;
  const post = await postForChange(database, id);
  if (post.cancelled_at) return;
  ensurePostEditable(post);
  throw new InstagramScheduleError("The publisher is busy. Try cancelling again in a moment.", 409);
}

export async function requestInstagramRetry(database: D1Database, id?: string) {
  const now = Date.now();
  const available = "state IN ('scheduled','failed','deferred') AND publish_at<=?";
  const at = new Date(now).toISOString();
  const updated = await database.prepare(`UPDATE instagram_posts
    SET state='scheduled', next_attempt=0, retry_requested=?, last_error=NULL, attempts=0
    WHERE id=COALESCE(?, (SELECT id FROM instagram_posts WHERE ${available} ORDER BY publish_at,id LIMIT 1))
    AND ${available}
    AND (SELECT lease_until FROM instagram_publisher WHERE id=1)<=? RETURNING id`)
    .bind(now, id ?? null, at, at, now).first();
  if (!updated) throw new InstagramScheduleError("There is no due post available to retry, or the publisher is busy.", 409);
}
