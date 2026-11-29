import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.mjs";

test("saved workflow history and publication receipts survive a GitHub API rate limit", async (t) => {
  const id = "published-reel";
  const saved = { id: 1, status: "completed", conclusion: "failure", event: "schedule", created_at: "2026-11-27T14:00:00Z" };
  const live = { ...saved, id: 2, conclusion: "success" };
  let limited = true;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("queue.json")) {
      return Response.json({ posts: [{ id, status: "approved", publishAt: saved.created_at }] });
    }
    if (url.endsWith("posting-policy.json")) return Response.json({ effectiveFrom: "2026-11-18T00:00:00Z" });
    if (url.endsWith("status.json")) return Response.json({ runs: [saved], publishedIds: [id], posts: {} });
    if (limited) return Response.json({}, { status: 403, headers: { "x-ratelimit-remaining": "0" } });
    if (url.includes("/matching-refs/")) return Response.json([{ ref: `refs/tags/instagram-post/${id}` }]);
    return Response.json({ workflow_runs: [live] });
  });
  const { getInstagramDashboard } = fixture({ "server-only": {} }).server("instagram");
  const fallback = await getInstagramDashboard();
  assert.deepEqual(fallback.unavailable, []);
  assert.equal(fallback.posts[0].label, "Published");
  assert.deepEqual(fallback.runs, [saved]);
  assert.match(fallback.savedRunsReason, /rate limit/);

  limited = false;
  const restored = await getInstagramDashboard({ refresh: true });
  assert.deepEqual(restored.runs, [live]);
  assert.equal(restored.savedRunsReason, null);
});
