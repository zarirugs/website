import { createHash, createPrivateKey, sign } from "node:crypto";
import { openAsBlob } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const api = "https://admin.zarirugs.com/api/instagram";
const keyFile = process.env.ZARI_INSTAGRAM_KEY ?? join(homedir(), ".config", "zarirugs", "instagram-codex.pem");

function token(key, scope) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = [
    encode({ alg: "EdDSA", typ: "JWT" }),
    encode({ iss: "codex-instagram", aud: api, scope, iat: now, exp: now + 240 }),
  ].join(".");
  return input + "." + sign(null, Buffer.from(input), key).toString("base64url");
}

async function request(key, scope, path, options = {}) {
  const response = await fetch(api + path, {
    ...options,
    redirect: "error",
    headers: { ...options.headers, Authorization: "Bearer " + token(key, scope) },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error ?? "ZARI Operations returned HTTP " + response.status);
  }
  return result;
}

function requestId(body) {
  const fields = [body.title, body.caption, body.mediaUrl, body.mediaType, body.category, body.publishAt];
  if (body.destination === "facebook" || body.destination === "both") fields.push(body.destination, Boolean(body.isAiGenerated));
  const hash = createHash("sha256")
    .update(JSON.stringify(fields))
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x80;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

async function main([action, arg, title]) {
  const usage = "Usage: instagram-service.mjs list [title] | list-facebook [title] | upload FILE TITLE | schedule REQUEST.json";
  const list = action === "list" || action === "list-facebook";
  if (!["list", "list-facebook", "upload", "schedule"].includes(action) || (!list && !arg) || (action === "upload" && !title)) {
    throw new Error(usage);
  }
  if (((await stat(keyFile)).mode & 0o077) !== 0) throw new Error("The Instagram private key requires permissions 0600.");
  const key = createPrivateKey(await readFile(keyFile));
  if (list) {
    const params = new URLSearchParams();
    if (arg) params.set("title", arg);
    if (action === "list-facebook") params.set("platform", "facebook");
    return request(key, action === "list-facebook" ? "queue:facebook:read" : "queue:read",
      "/publish" + (params.size ? "?" + params : ""));
  }
  if (action === "upload") {
    const type = /\.mp4$/i.test(arg) ? "video/mp4" : /\.jpe?g$/i.test(arg) ? "image/jpeg" : null;
    if (!type) throw new Error("Choose an MP4 or JPEG.");
    const file = await openAsBlob(arg, { type });
    const max = type === "video/mp4" ? 50 : 8;
    if (!file.size || file.size > max * 1024 ** 2) throw new Error("The selected file must fit within " + max + " MiB.");
    const form = new FormData();
    form.set("title", title);
    form.set("file", file, type === "video/mp4" ? "reel.mp4" : "photo.jpg");
    return request(key, "media:upload", "/media", { method: "POST", body: form });
  }
  const body = { ...JSON.parse(await readFile(arg, "utf8")), action: "schedule" };
  const scope = body.destination === "facebook" || body.destination === "both" ? "queue:facebook:schedule" : "queue:schedule";
  return request(key, scope, "/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": requestId(body) },
    body: JSON.stringify(body),
  });
}

try {
  console.log(JSON.stringify(await main(process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Instagram command failed.");
  process.exitCode = 1;
}
