import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.mjs";
import * as calendar from "../instagram-worker/calendar.mjs";
import { tickFacebook } from "../instagram-worker/facebook.mjs";

const origin = "https://admin.zarirugs.com";
const when = Date.parse("2026-12-09T14:00:00.000Z");
const setup = () => fixture({ "server-only": {}, "../../instagram-worker/calendar.mjs": calendar });
const schedule = {
  action: "schedule", title: "A rug", caption: "Approved caption", mediaType: "REELS", category: "education",
  mediaUrl: "https://zarirugs.com/marketing/instagram/fixture.mp4", publishAt: "2098-12-09T19:30",
};

function request(body) {
  return new Request(origin + "/api/instagram/publish", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

function seed(sqlite, id, platform, type, at = when) {
  const extension = type === "REELS" ? "mp4" : "jpg";
  sqlite.prepare(`INSERT INTO instagram_posts (id,platform,title,caption,media_url,media_type,category,publish_at,state,facebook_ai_generated)
    VALUES (?,?,?,'Approved caption',?,?,'education',?,'scheduled',1)`)
    .run(id, platform, id, `https://zarirugs.com/marketing/instagram/fixture.${extension}`, type, new Date(at).toISOString());
}

function mockGraph(t, handler, pageId = "123") {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "manual");
    url = new URL(url);
    if (url.hostname === "zarirugs.com") return new Response(null, { headers: {
      "Content-Type": url.pathname.endsWith(".mp4") ? "video/mp4" : "image/jpeg",
    } });
    if (url.pathname === "/v27.0/me") return Response.json({ id: pageId, name: "Zari Rugs" });
    if (url.pathname === "/v27.0/123/published_posts") return Response.json({ data: [] });
    return handler(url, options);
  });
}

const facebookEnv = (database) => ({ ZARI_DB: database, FACEBOOK_PAGE_ID: "123", FACEBOOK_PAGE_ACCESS_TOKEN: "test-token" });

test("the portal gates Facebook activation, saves both destinations atomically and cancels one copy", async () => {
  const { sqlite, route } = setup();
  const { POST } = route("instagram/publish");
  sqlite.exec("UPDATE instagram_publisher SET enabled=1");
  assert.equal((await POST(request({ ...schedule, destination: "both" }))).status, 503);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM instagram_posts").get().total, 0);
  sqlite.exec("UPDATE facebook_publisher SET connection='connected'");
  const response = await POST(request({ ...schedule, destination: "both", isAiGenerated: true }));
  assert.equal(response.status, 202);
  const { postIds } = await response.json();
  const rows = sqlite.prepare("SELECT id,platform,facebook_ai_generated,publish_at FROM instagram_posts ORDER BY platform").all();
  assert.deepEqual(rows.map((row) => ({ ...row })), [
    { id: postIds.facebook, platform: "facebook", facebook_ai_generated: 1, publish_at: "2098-12-09T14:00:00.000Z" },
    { id: postIds.instagram, platform: "instagram", facebook_ai_generated: 0, publish_at: "2098-12-09T14:00:00.000Z" },
  ]);
  assert.equal((await POST(request({ action: "cancel", postId: postIds.facebook }))).status, 404);
  assert.equal((await POST(request({ action: "cancel", postId: postIds.facebook, destination: "facebook" }))).status, 202);
  const state = sqlite.prepare("SELECT state FROM instagram_posts WHERE id=?");
  assert.equal(state.get(postIds.facebook).state, "archived");
  assert.equal(state.get(postIds.instagram).state, "scheduled");
});

test("Facebook-only scheduling works even when Instagram is at capacity", async () => {
  const { sqlite, route } = setup();
  const { POST } = route("instagram/publish");
  const at = Date.parse("2098-12-09T13:00:00.000Z");
  for (let index = 0; index < calendar.weeklyLimit; index++) seed(sqlite, `ig-${index}`, "instagram", "REELS", at);
  sqlite.exec("UPDATE instagram_publisher SET enabled=1; UPDATE facebook_publisher SET connection='connected'");
  assert.equal((await POST(request({ ...schedule, destination: "both" }))).status, 409);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM instagram_posts WHERE platform='facebook'").get().total, 0);
  assert.equal((await POST(request({ ...schedule, destination: "facebook" }))).status, 202);
});

test("the Worker prepares a Facebook Reel before its time and reconciles the same Reel after an ambiguous finish", async (t) => {
  const { sqlite, database } = setup();
  seed(sqlite, "facebook-reel", "facebook", "REELS");
  seed(sqlite, "instagram-post", "instagram", "IMAGE");
  let finishCalls = 0;
  let uploaded = false;
  mockGraph(t, (url, options) => {
    const path = url.pathname;
    if (url.hostname === "rupload.facebook.com") {
      assert.equal(options.headers.Authorization, "OAuth test-token");
      uploaded = true;
      return Response.json({ success: true });
    }
    if (path === "/v27.0/456") {
      const status = finishCalls === 0 ? { uploading_phase: { status: "not_started" } }
        : { publishing_phase: { publish_status: "published" } };
      return Response.json({ status });
    }
    assert.equal(path, "/v27.0/123/video_reels");
    if (options.body.get("upload_phase") === "start") return Response.json({ video_id: "456" });
    assert.equal(options.body.get("video_id"), "456");
    assert.equal(options.body.get("is_ai_generated"), "true");
    finishCalls++;
    throw new TypeError("connection closed after Meta accepted the request");
  });
  await tickFacebook(facebookEnv(database), when - 2 * 60_000);
  assert.equal(uploaded, true);
  assert.equal(finishCalls, 0);
  await tickFacebook(facebookEnv(database), when);
  await tickFacebook(facebookEnv(database), when + 2 * 60_000);
  await tickFacebook(facebookEnv(database), when + 3 * 60_000);
  const read = sqlite.prepare("SELECT state,media_id FROM instagram_posts WHERE id=?");
  assert.deepEqual({ ...read.get("facebook-reel") }, { state: "published", media_id: "456" });
  assert.deepEqual({ ...read.get("instagram-post") }, { state: "scheduled", media_id: null });
  assert.equal(finishCalls, 1);
});

test("a Facebook photo uses the approved caption and an unconfirmed submission cannot be retried blindly", async (t) => {
  const { sqlite, database, route } = setup();
  seed(sqlite, "confirmed-photo", "facebook", "IMAGE", when - 60_000);
  seed(sqlite, "unconfirmed-photo", "facebook", "IMAGE");
  let photoCalls = 0;
  mockGraph(t, (url, options) => {
    assert.equal(url.pathname, "/v27.0/123/photos");
    assert.equal(options.body.get("caption"), "Approved caption");
    if (++photoCalls === 1) return Response.json({ id: "456", post_id: "123_456" });
    throw new TypeError("connection closed after submission");
  });
  await tickFacebook(facebookEnv(database), when);
  await tickFacebook(facebookEnv(database), when + 60_000);
  const read = sqlite.prepare("SELECT state,media_id,publish_requested_at FROM instagram_posts WHERE id=?");
  assert.equal(read.get("confirmed-photo").media_id, "123_456");
  assert.equal(read.get("unconfirmed-photo").state, "failed");
  assert.ok(read.get("unconfirmed-photo").publish_requested_at);
  const retry = await route("instagram/publish").POST(request({ action: "retry", postId: "unconfirmed-photo", destination: "facebook" }));
  assert.equal(retry.status, 409);
  await tickFacebook(facebookEnv(database), when + 5 * 60_000);
  assert.equal(photoCalls, 2);
});
