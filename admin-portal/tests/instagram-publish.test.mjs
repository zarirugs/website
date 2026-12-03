import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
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

test("admins can edit scheduled content and replace media while preserving unchanged media verification", async () => {
  const { sqlite, route, deny } = setup();
  const { POST } = route("instagram/publish");
  addPost(sqlite, "fixture-reel", "processing", "2098-12-01T14:00:00.000Z");
  sqlite.exec(`UPDATE instagram_publisher SET enabled=1;
    UPDATE instagram_posts SET media_etag='approved', media_sha256='hash', container_id='123';`);
  const body = {
    action: "edit", postId: "fixture-reel", title: "Updated title", caption: "Updated caption",
    mediaUrl: "https://zarirugs.com/marketing/instagram/fixture.mp4",
    mediaType: "REELS", category: "trend", publishAt: "2098-12-01T20:30",
  };
  const read = () => sqlite.prepare("SELECT * FROM instagram_posts").get();
  assert.equal((await POST(request(body))).status, 202);
  let post = read();
  assert.equal(post.title, body.title);
  assert.equal(post.caption, body.caption);
  assert.equal(post.category, body.category);
  assert.equal(post.publish_at, "2098-12-01T15:00:00.000Z");
  assert.equal(post.state, "scheduled");
  assert.equal(post.container_id, null);
  assert.equal(post.media_etag, "approved");
  assert.equal(post.media_sha256, "hash");

  const updated = { ...body, mediaType: "IMAGE", mediaUrl: "https://zarirugs.com/api/media/photo" };
  assert.equal((await POST(request(updated))).status, 202);
  post = read();
  assert.equal(post.media_url, updated.mediaUrl);
  assert.equal(post.media_type, updated.mediaType);
  assert.equal(post.media_etag, null);
  assert.equal(post.media_sha256, null);
  deny();
  assert.equal((await POST(request(updated))).status, 401);
});

test("cancelling records history once and frees a slot while protecting published or in-flight posts", async () => {
  const { sqlite, database, route, server } = setup();
  const { POST } = route("instagram/publish");
  const postDate = "2098-12-02T14:00:00.000Z";
  addPost(sqlite, "cancel-this", "scheduled", postDate);
  addPost(sqlite, "prepared", "processing", postDate);
  addPost(sqlite, "in-flight", "processing", postDate);
  addPost(sqlite, "already-published", "published", postDate);
  sqlite.exec(`UPDATE instagram_publisher SET enabled=1;
    UPDATE instagram_posts SET publish_requested_at=CURRENT_TIMESTAMP WHERE id='in-flight';`);
  const cancel = (postId) => POST(request({ action: "cancel", postId }));
  const newSchedule = {
    action: "schedule", title: "Replacement Reel", caption: "Test caption",
    mediaUrl: "https://zarirugs.com/marketing/instagram/fixture.mp4",
    mediaType: "REELS", category: "education", publishAt: "2098-12-02T21:30",
  };
  assert.equal((await POST(request(newSchedule))).status, 409);
  sqlite.prepare("UPDATE instagram_publisher SET lease_until=?").run(Date.now() + 60000);
  assert.equal((await cancel("cancel-this")).status, 409);
  sqlite.exec("UPDATE instagram_publisher SET lease_until=0");
  assert.equal((await cancel("in-flight")).status, 409);
  assert.equal((await cancel("already-published")).status, 409);
  assert.equal((await cancel("missing-post")).status, 404);
  assert.equal((await cancel("cancel-this")).status, 202);
  assert.equal((await cancel("cancel-this")).status, 202);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM instagram_activity WHERE post_id='cancel-this'").get().count, 1);
  assert.equal((await POST(request(newSchedule))).status, 202);
  assert.equal((await cancel("prepared")).status, 202);
  assert.equal((await POST(request({ ...newSchedule, action: "edit", postId: "cancel-this" }))).status, 409);

  const { posts, events } = await server("instagram-cloudflare").getCloudflareInstagramDashboard(database);
  assert.ok(posts.some((post) => post.id === "cancel-this" && post.label === "Cancelled" && !post.canEdit && !post.canRetry));
  assert.ok(events.some((event) => event.title === "cancel-this" && event.state === "cancelled"));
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
  assert.equal((await POST(request({ ...body, publishAt: "2098-11-30T21:30" }))).status, 202);
  assert.equal((await POST(request({ ...body, publishAt: "2098-11-30T22:30" }))).status, 202);
  const weekFull = await POST(request({ ...body, publishAt: "2098-11-30T23:30" }));
  assert.equal(weekFull.status, 409);
  assert.match((await weekFull.json()).error, /already has 4 posts/);
  assert.equal((await POST(request({ ...body, publishAt: "2098-12-01T00:00" }))).status, 202);
  for (const hour of ["10:00", "14:00"]) {
    assert.equal((await POST(request({ ...body, category: "trend", publishAt: "2098-12-01T" + hour }))).status, 202);
  }
  const trendFull = await POST(request({ ...body, category: "trend", publishAt: "2098-12-01T19:30" }));
  assert.equal(trendFull.status, 409);
  assert.match((await trendFull.json()).error, /already has 2 trend posts/);
  assert.equal((await POST(request({ ...body, mediaUrl: "https://example.com/reel.mp4" }))).status, 400);
});

test("Instagram service requests require the right scope and schedule each request ID once", async () => {
  const account = "fixture-service";
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  let database;
  const uploaded = [];
  const app = fixture({
    "server-only": {},
    "../../instagram-worker/calendar.mjs": calendar,
    "@/lib/server/database": { getDatabase: async () => database },
    "@/lib/server/instagram-service-account": {
      instagramServiceAccount: { id: account, publicKey: publicKey.export({ format: "jwk" }).x },
    },
    "@/lib/server/media": {
      getMediaBucket: async () => ({ put: async (key) => uploaded.push(key) }),
    },
  });
  database = app.database;
  app.deny();
  app.sqlite.exec("UPDATE instagram_publisher SET enabled=1");
  const { POST, GET } = app.route("instagram/publish");
  const { POST: upload } = app.route("instagram/media");
  function token(scope, options = {}) {
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: "EdDSA", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify({
      iss: account, aud: origin + "/api/instagram", scope, iat: now, exp: now + 120, ...options,
    })).toString("base64url");
    const input = header + "." + body;
    return input + "." + sign(null, Buffer.from(input), privateKey).toString("base64url");
  }
  const url = origin + "/api/instagram/publish";
  const requestId = "25826c7c-9d9d-4e16-9864-dfdfef21525a";
  const body = {
    action: "schedule", title: "Service Reel", caption: "Test caption",
    mediaUrl: "https://zarirugs.com/marketing/instagram/fixture.mp4",
    mediaType: "REELS", category: "education", publishAt: "2098-11-30T19:30",
  };
  const requestFor = (scope, body, auth = token(scope)) => new Request(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${auth}`, "Idempotency-Key": requestId },
    body: JSON.stringify(body),
  });
  assert.equal((await GET(new Request(url))).status, 401);
  assert.equal((await POST(requestFor("queue:read", body))).status, 401);
  assert.equal((await POST(requestFor("queue:schedule", body, token("queue:schedule", { exp: 1 })))).status, 401);
  const signed = token("queue:schedule");
  const signatureStart = signed.lastIndexOf(".") + 1;
  const tampered = signed.slice(0, signatureStart) + (signed[signatureStart] === "A" ? "B" : "A") + signed.slice(signatureStart + 1);
  assert.equal((await POST(requestFor("queue:schedule", body, tampered))).status, 401);
  assert.equal((await POST(requestFor("queue:schedule", { action: "retry" }))).status, 403);
  for (let i = 0; i < 2; i += 1) {
    const response = await POST(requestFor("queue:schedule", body));
    assert.equal(response.status, 202);
    assert.equal((await response.json()).postId, requestId);
  }
  assert.equal((await POST(requestFor("queue:schedule", { ...body, caption: "Changed" }))).status, 409);
  for (const action of ["edit", "cancel"]) {
    assert.equal((await POST(requestFor("queue:schedule", { ...body, action, postId: requestId }))).status, 403);
  }
  assert.equal(app.sqlite.prepare("SELECT COUNT(*) AS count FROM instagram_posts").get().count, 1);
  assert.equal(app.sqlite.prepare("SELECT approved_by FROM instagram_posts").get().approved_by, "service:" + account);
  const queue = await GET(new Request(url, { headers: { Authorization: `Bearer ${token("queue:read")}` } }));
  assert.deepEqual((await queue.json()).posts.map((post) => post.id), [requestId]);

  function uploadRequest(scope) {
    const form = new FormData();
    form.set("title", "Service Reel");
    form.set("file", new File(["test"], "test.mp4", { type: "video/mp4" }));
    return new Request(origin + "/api/instagram/media", {
      method: "POST", headers: { Authorization: `Bearer ${token(scope)}` }, body: form,
    });
  }
  assert.equal((await upload(uploadRequest("queue:schedule"))).status, 401);
  const result = await upload(uploadRequest("media:upload"));
  assert.equal(result.status, 201);
  assert.match((await result.json()).mediaUrl, /^https:\/\/zarirugs\.com\/api\/media\//);
  assert.equal(uploaded.length, 1);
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
    assert.ok(sqlite.prepare("SELECT publish_requested_at FROM instagram_posts WHERE id='fixture-reel'").get().publish_requested_at);
      return Response.json({ id: "789" });
    }
    throw new Error("Unexpected request");
  });
  addPost(sqlite, "fixture-reel", "scheduled", "2025-01-01T00:00:00.000Z");
  addPost(sqlite, "cancelled-reel", "archived", "2024-01-01T00:00:00.000Z");
  sqlite.exec("UPDATE instagram_posts SET cancelled_at=CURRENT_TIMESTAMP WHERE id='cancelled-reel'");
  await tick(env);
  assert.equal(sqlite.prepare("SELECT connection FROM instagram_publisher").get().connection, "connected");
  assert.equal(creates, 0);
  sqlite.exec("UPDATE instagram_publisher SET enabled=1");
  await Promise.all([tick(env), tick(env)]);
  assert.equal(creates, 1);
  assert.equal(publishes, 0);
  assert.equal(sqlite.prepare("SELECT container_id FROM instagram_posts WHERE id='fixture-reel'").get().container_id, "456");
  sqlite.exec("UPDATE instagram_posts SET next_attempt=0");
  await Promise.all([tick(env), tick(env)]);
  assert.equal(creates, 1);
  assert.equal(publishes, 1);
  assert.deepEqual({ ...sqlite.prepare("SELECT state,media_id FROM instagram_posts WHERE id='fixture-reel'").get() },
    { state: "published", media_id: "789" });
  assert.equal(sqlite.prepare("SELECT state FROM instagram_posts WHERE id='cancelled-reel'").get().state, "archived");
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
