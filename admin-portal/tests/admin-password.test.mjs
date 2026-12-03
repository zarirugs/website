import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.mjs";

const origin = "https://admin.zarirugs.com";
const email = "admin@example.com";
const initialPassword = "test-initial-password";
const newPassword = "test-updated-password";

function request(path, body, headers = {}) {
  return new Request(`${origin}/api/auth/${path}`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function setup() {
  const emails = [];
  const pending = [];
  const app = fixture({
    "@opennextjs/cloudflare": {
      getCloudflareContext: async () => ({
        env: {
          ZARI_DB: app.database,
          ADMIN_BOOTSTRAP_TOKEN: "fixture-bootstrap",
          ADMIN_PASSWORD_EMAIL: { send: async (message) => { emails.push(message); } },
        },
        ctx: { waitUntil: (promise) => { pending.push(promise); } },
      }),
    },
    "@/lib/server/guard": {
      async authenticatedAdminContext(req) {
        const admin = await app.server("auth").getAuthenticatedAdmin(req, app.database);
        return admin ? { admin, database: app.database } : null;
      },
    },
  });
  const { POST: bootstrap } = app.route("auth/bootstrap");
  const response = await bootstrap(request("bootstrap", {
    fullName: "Test Admin", email, password: initialPassword, bootstrapToken: "fixture-bootstrap",
  }));
  assert.equal(response.status, 201);

  return {
    ...app, emails, pending, cookie: response.headers.get("Set-Cookie").split(";")[0],
    forgot: app.route("auth/forgot-password").POST,
    reset: app.route("auth/reset-password").POST,
    login: app.route("auth/login").POST,
    change: app.route("auth/change-password").POST,
  };
}

function resetToken(message) {
  const link = new URL(message.text.match(/https:\/\/\S+/)[0]);
  assert.equal(link.origin, origin);
  assert.equal(link.pathname, "/reset-password");
  assert.equal(link.search, "");
  return link.hash.slice(1);
}

test("reset emails are private and rate limited, and only one concurrent reset can succeed", async () => {
  const { forgot, reset, login, emails, pending, sqlite, cookie, database, server } = await setup();
  const auth = server("auth");
  const account = await auth.findAdminByEmail(database, email);
  const accepted = await Promise.all([
    forgot(request("forgot-password", { email })),
    forgot(request("forgot-password", { email: email.toUpperCase() })),
    forgot(request("forgot-password", { email: "unknown@example.com" })),
  ]);
  for (const response of accepted) {
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { accepted: true });
  }
  await Promise.all(pending);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, email);
  const token = resetToken(emails[0]);
  assert.equal(sqlite.prepare("SELECT token_hash FROM admin_password_resets").get().token_hash, await server("crypto").sha256(token));

  assert.equal((await reset(request("reset-password", { token, password: "too short" }))).status, 400);
  const submit = () => reset(request("reset-password", { token, password: newPassword }));
  const responses = await Promise.all([submit(), submit()]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 400]);
  assert.equal(await auth.getAuthenticatedAdmin(request("me", {}, { Cookie: cookie }), database), null);
  assert.equal((await login(request("login", { email, password: initialPassword }))).status, 401);
  const signedIn = await login(request("login", { email, password: newPassword }));
  assert.equal(signedIn.status, 200);
  assert.equal(await auth.createAdminSession(database, account.id, account.password_hash), null);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM admin_sessions").get().count, 1);
});

test("password changes require the current password and invalidate outstanding links", async () => {
  const { change, forgot, reset, emails, sqlite, cookie } = await setup();
  assert.equal((await forgot(request("forgot-password", { email }, { Origin: "https://example.com" }))).status, 403);
  await forgot(request("forgot-password", { email }));
  const token = resetToken(emails[0]);
  const payload = { currentPassword: initialPassword, password: newPassword };
  assert.equal((await change(request("change-password", payload))).status, 401);
  assert.equal((await change(request("change-password", { ...payload, currentPassword: "incorrect" }, { Cookie: cookie }))).status, 400);
  assert.equal((await change(request("change-password", payload, { Cookie: cookie }))).status, 200);
  assert.equal((await reset(request("reset-password", { token, password: initialPassword }))).status, 400);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM admin_sessions").get().count, 0);
});

test("expired reset links cannot change the password and can be replaced", async () => {
  const { forgot, reset, emails, sqlite } = await setup();
  await forgot(request("forgot-password", { email }));
  const token = resetToken(emails[0]);
  sqlite.exec("UPDATE admin_password_resets SET expires_at=0, requested_at=0");
  assert.equal((await reset(request("reset-password", { token, password: newPassword }))).status, 400);
  await forgot(request("forgot-password", { email }));
  assert.equal(emails.length, 2);
  assert.notEqual(resetToken(emails[1]), token);
});
