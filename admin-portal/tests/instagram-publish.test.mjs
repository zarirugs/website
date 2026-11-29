import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import test from "node:test";
import { fixture } from "./fixture.mjs";

function request(body, origin = "https://admin.zarirugs.com") {
  return new Request("https://admin.zarirugs.com/api/instagram/publish", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("Instagram retry requires an admin session, a same-origin request and an eligible post", async () => {
  const calls = [];
  let configured = true;
  const setup = fixture({
    "@/lib/server/instagram": {
      getInstagramDashboard: async ({ refresh }) => {
        assert.equal(refresh, true);
        return { posts: [
          { id: "missed-reel", label: "Overdue" },
          { id: "future-reel", label: "Scheduled" },
          { id: "done-reel", label: "Published" },
          { id: "unverified-reel", label: "Unverified" },
        ] };
      },
      isRetryableInstagramPost: (value) => value === "Overdue",
    },
    "@/lib/server/instagram-dispatch": {
      getInstagramDispatchApp: async () => configured ? {} : null,
      dispatchInstagram: async (_app, id) => {
        calls.push(id);
        return 123;
      },
    },
  });
  const { POST } = setup.route("instagram/publish");
  const retry = (postId, origin) => POST(request({ action: "retry", postId }, origin));
  assert.equal((await retry("missed-reel", "https://example.com")).status, 403);
  assert.equal((await retry("future-reel")).status, 409);
  assert.equal((await retry("done-reel")).status, 409);
  assert.equal((await retry("unverified-reel")).status, 503);
  assert.equal((await retry("missing-reel")).status, 404);
  assert.equal((await retry("branch/reel")).status, 400);
  configured = false;
  assert.equal((await retry("missed-reel")).status, 503);
  configured = true;
  assert.deepEqual(calls, []);
  const result = await retry("missed-reel");
  assert.equal(result.status, 202);
  assert.deepEqual(await result.json(), { runId: 123 });
  assert.equal((await POST(request({ action: "check" }))).status, 202);
  assert.deepEqual(calls, ["missed-reel", null]);
  setup.deny();
  assert.equal((await retry("missed-reel")).status, 401);
});

test("dispatch signs a short-lived JWT and sends only the selected post to main", async (t) => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const app = {
    appId: "123",
    installationId: "456",
    privateKey: privateKey.export({ format: "pem", type: "pkcs1" }),
  };
  const setup = fixture({
    "server-only": {},
    "@opennextjs/cloudflare": {
      getCloudflareContext: async () => ({ env: { GITHUB_INSTAGRAM_DISPATCH_APP: JSON.stringify(app) } }),
    },
  });
  const { dispatchInstagram, getInstagramDispatchApp } = setup.server("instagram-dispatch");
  assert.deepEqual(await getInstagramDispatchApp(), app);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return url.includes("/access_tokens")
      ? Response.json({ token: "fixture-token" }, { status: 201 })
      : Response.json({ workflow_run_id: 9876 });
  });
  assert.equal(await dispatchInstagram(app, "missed-reel"), 9876);
  const [access, dispatch] = calls;
  assert.equal(access.url, "https://api.github.com/app/installations/456/access_tokens");
  assert.deepEqual(access.body, { repositories: ["website"], permissions: { actions: "write" } });
  const [header, payload, signature] = access.headers.authorization.slice(7).split(".");
  assert.equal(verify("RSA-SHA256", Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, "base64url")), true);
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  assert.equal(claims.iss, "123");
  assert.ok(claims.exp - claims.iat < 600);
  assert.equal(dispatch.url, "https://api.github.com/repos/zarirugs/website/actions/workflows/instagram-publish.yml/dispatches");
  assert.equal(dispatch.headers.authorization, "Bearer fixture-token");
  assert.deepEqual(dispatch.body, { ref: "main", inputs: { connection_only: false, post_id: "missed-reel" } });
  await dispatchInstagram(app, null);
  assert.deepEqual(calls.at(-1).body, { ref: "main", inputs: { connection_only: true } });
});
