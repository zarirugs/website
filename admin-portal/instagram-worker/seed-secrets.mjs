import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";

const wrangler = "./node_modules/.bin/wrangler";
const config = "admin-portal/instagram-worker/wrangler.jsonc";
const bindings = JSON.parse(execFileSync(wrangler, ["secret", "list", "--config", config], { encoding: "utf8" }));
const present = new Set(bindings.map(({ name }) => name));
const values = {};
for (const key of ["INSTAGRAM_ACCOUNT_ID", "INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_GRAPH_VERSION"]) {
  const value = process.env[key];
  if (!present.has(key) && value) values[key] = value;
  if (!present.has(key) && !value && key !== "INSTAGRAM_GRAPH_VERSION") throw new Error(`Missing ${key} for the initial Cloudflare deployment.`);
}
if (!present.has("INSTAGRAM_TOKEN_KEY")) values.INSTAGRAM_TOKEN_KEY = randomBytes(32).toString("base64");
if (!Object.keys(values).length) {
  console.log("Instagram Worker secrets are already set.");
} else {
  execFileSync(wrangler, ["secret", "bulk", "--config", config], {
    input: JSON.stringify(values),
    stdio: ["pipe", "inherit", "inherit"],
  });
}
