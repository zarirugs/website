import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.mjs";
import * as calendar from "../instagram-worker/calendar.mjs";
import { tick } from "../instagram-worker/index.mjs";
import { verifyMedia } from "../instagram-worker/meta.mjs";

const origin = "https://admin.zarirugs.com";
function request(body, from = origin) {
  return new Request(origin + "/api/instagram/publish", {
    method: "POST",
    headers: { Origin: from, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const setup = () => fixture({
  "server-only": {},
  "../../instagram-worker/calendar.mjs": calendar,
});

function addPost(sqlite, id, state, publishAt = "2026-11-29T11:00:00.000Z") {
  sqlite.prepare(`INSERT INTO instagram_posts(id,title,caption,media_url,media_type,category,publish_at,state)
    VALUES (?,?,'Caption','https://zarirugs.com/marketing/instagram/fixture.mp4','REELS','education',?,?)`)
    .run(id, id, publishAt, state);
}

test("the portal accepts retries for due posts and guards admin and future-post access", async () => {
  const { sqlite, route, deny } = setup();
  const { POST } = route("instagram/publish");
  addPost(sqlite, "late-reel", "failed", "2025-01-01T00:00:00.000Z");
  addPost(sqlite, "future-reel", "scheduled", "2099-11-30T14:00:00.000Z");
  const tryPost = (postId, from) => POST(request({ action: "retry", postId }, from));
  assert.equal((await tryPost("late-reel", "https://example.com")).status, 403);
  assert.equal((await tryPost("late-reel")).status, 503);
  sqlite.exec("UPDATE instagram_publisher SET enabled=1");
  assert.equal((await tryPost("future-reel")).status, 409);
  assert.equal((await tryPost("late-reel")).status, 202);
  assert.equal(sqlite.prepare("SELECT state FROM instagram_posts WHERE id='late-reel'").get().state, "scheduled");
  assert.equal((await POST(request({ action: "check" }))).status, 202);
  deny();
  assert.equal((await tryPost("late-reel")).status, 401);
});

test("the portal allows same-day scheduling and rescheduling within the IST weekly limits", async () => {
  const { sqlite, route } = setup();
  sqlite.exec("UPDATE instagram_publisher SET enabled=1");
  const { POST } = route("instagram/publish");
  const body = {
    action: "schedule", title: "A new Reel", caption: "Test caption",
    mediaUrl: "https://zarirugs.com/marketing/instagram/fixture.mp4",
    mediaType: "REELS", category: "education", publishAt: "2098-11-30T19:30",
  };
  assert.equal((await POST(request(body))).status, 202);
  const post = sqlite.prepare("SELECT * FROM instagram_posts").get();
  assert.equal(post.publish_at, "2098-11-30T14:00:00.000Z");
  assert.equal(post.approved_by, "test-admin");
  assert.equal((await POST(request({ ...body, title: "Another Reel", publishAt: "2098-11-29T19:30" }))).status, 202);
  const another = sqlite.prepare("SELECT id FROM instagram_posts WHERE title='Another Reel'").get();
  assert.equal((await POST(request({ action: "reschedule", postId: another.id, publishAt: "2098-11-30T20:30" }))).status, 202);
  assert.equal(sqlite.prepare("SELECT publish_at FROM instagram_posts WHERE id=?").get(another.id).publish_at, "2098-11-30T15:00:00.000Z");
  const educationFull = await POST(request({ ...body, publishAt: "2098-11-30T21:30" }));
  assert.equal(educationFull.status, 409);
  assert.match((await educationFull.json()).error, /already has 2 education posts/);
  assert.equal((await POST(request({ ...body, category: "trend", publishAt: "2098-11-30T21:30" }))).status, 202);
  assert.equal((await POST(request({ ...body, category: "trend", publishAt: "2098-11-30T22:30" }))).status, 202);
  const weekFull = await POST(request({ ...body, publishAt: "2098-11-30T23:30" }));
  assert.equal(weekFull.status, 409);
  assert.match((await weekFull.json()).error, /already has 4 posts/);
  assert.equal((await POST(request({ ...body, publishAt: "2098-12-01T00:00" }))).status, 202);
  assert.equal((await POST(request({ ...body, mediaUrl: "https://example.com/reel.mp4" }))).status, 400);
});

test("the Cloudflare tick publishes once even if a post was already published today", async (t) => {
  const { sqlite, database } = fixture();
  let creates = 0;
  let publishes = 0;
  const env = { ZARI_DB: database, INSTAGRAM_ACCOUNT_ID: "123", INSTAGRAM_ACCESS_TOKEN: "fixture-token" };
  t.mock.method(globalThis, "fetch", async (raw, options) => {
    assert.equal(options.redirect, "manual");
    const url = new URL(raw);
    if (url.hostname === "zarirugs.com") return new Response(null, { headers: { "content-type": "video/mp4" } });
    if (url.pathname.endsWith("/me")) return Response.json({ id: "123", username: "zarirugs" });
    if (url.pathname.endsWith("/media") && options.method === "GET") {
      return Response.json({ data: [{ id: "earlier-post", timestamp: new Date().toISOString(), media_product_type: "FEED" }] });
    }
    if (url.pathname.endsWith("/media")) {
      creates += 1;
      return Response.json({ id: "456" });
    }
    if (url.pathname.endsWith("/456")) return Response.json({ status_code: "FINISHED" });
    if (url.pathname.endsWith("/media_publish")) {
      publishes += 1;
      assert.ok(sqlite.prepare("SELECT publish_requested_at FROM instagram_posts").get().publish_requested_at);
      return Response.json({ id: "789" });
    }
    throw new Error("Unexpected request");
  });
  addPost(sqlite, "fixture-reel", "scheduled", "2025-01-01T00:00:00.000Z");
  await tick(env);
  assert.equal(sqlite.prepare("SELECT connection FROM instagram_publisher").get().connection, "connected");
  assert.equal(creates, 0);
  sqlite.exec("UPDATE instagram_publisher SET enabled=1");
  await Promise.all([tick(env), tick(env)]);
  assert.equal(creates, 1);
  assert.equal(publishes, 0);
  assert.equal(sqlite.prepare("SELECT container_id FROM instagram_posts").get().container_id, "456");
  sqlite.exec("UPDATE instagram_posts SET next_attempt=0");
  await Promise.all([tick(env), tick(env)]);
  assert.equal(creates, 1);
  assert.equal(publishes, 1);
  assert.deepEqual({ ...sqlite.prepare("SELECT state,media_id FROM instagram_posts").get() },
    { state: "published", media_id: "789" });
});


test("the Worker verifies imported media with its approved ETag", async (t) => {
  let etag = '"approved"';
  t.mock.method(globalThis, "fetch", async (_url, { method }) => {
    assert.equal(method, "HEAD");
    return new Response(null, { headers: { "content-type": "video/mp4", etag } });
  });
  const post = {
    media_type: "REELS", media_url: "https://zarirugs.com/marketing/instagram/fixture.mp4",
    media_sha256: "verified-in-ci", media_etag: '"approved"',
  };
  await verifyMedia(post);
  etag = '"changed"';
  await assert.rejects(verifyMedia(post), /differs from the approved file/);
});
