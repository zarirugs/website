import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const refs = (prefix) => execFileSync("git", ["for-each-ref", "--sort=taggerdate",
  "--format=%(refname:strip=2)%09%(taggerdate:iso-strict)%09%(contents:subject)", `refs/tags/${prefix}/`], {
  encoding: "utf8",
}).trim().split("\n").filter(Boolean).map((line) => line.split("\t"));
const readGit = (path) => JSON.parse(execFileSync("git", ["show", `origin/main:${path}`], { encoding: "utf8" }));
const { posts } = readGit("marketing/queue.json");
const { effectiveFrom } = readGit("marketing/posting-policy.json");
const published = new Map(refs("instagram-post").map(([tag, date, details]) => {
  let receipt;
  try { receipt = JSON.parse(details); } catch { receipt = {}; }
  return [tag.slice("instagram-post/".length), {
    at: new Date(receipt.publishedAt || date).toISOString(),
    mediaId: receipt.mediaId ?? null,
  }];
}));
const containers = new Map(refs("instagram-container").map(([tag]) => {
  const [, postId, container] = tag.split("/");
  return [postId, container];
}));
const sql = (value) => value == null ? "NULL" : "'" + String(value).replaceAll("'", "''") + "'";
const statements = [];

async function verifiedMediaTag(post) {
  const url = new URL(post.mediaUrl);
  if (url.origin !== "https://zarirugs.com") throw new Error(`Unexpected media host for ${post.id}.`);
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000) });
  const etag = response.headers.get("etag");
  if (!response.ok || !etag || !/^"[^"]+"$/.test(etag)) {
    throw new Error(`The approved media for ${post.id} has no usable ETag.`);
  }
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > 50 * 1024 * 1024) throw new Error(`Approved media is too large for ${post.id}.`);
    hash.update(chunk);
  }
  if (hash.digest("hex") !== post.mediaSha256) throw new Error(`Public media differs from the approved file for ${post.id}.`);
  return etag;
}

for (const post of posts) {
  const receipt = published.get(post.id);
  if (!receipt && post.status !== "approved") continue;
  const container = containers.get(post.id);
  const state = receipt ? "published" : Date.parse(post.publishAt) < Date.parse(effectiveFrom) ? "archived"
    : post.publishingMode === "instagram-native-music" ? "native" : "scheduled";
  const etag = state === "scheduled" && post.mediaSha256 ? await verifiedMediaTag(post) : null;
  const title = post.id.replace(/^\d{4}-\d{2}-\d{2}-/, "").replaceAll("-", " ");
  const values = [
    post.id, title, post.caption, post.mediaUrl, post.mediaType, post.mediaSha256 ?? null, post.contentCategory ?? null,
    new Date(post.publishAt).toISOString(), state, post.approval?.method ?? null, container ?? null,
    // The old checkpoint recorded the container before publication. Recover it before creating another.
    (!receipt && container) ? new Date().toISOString() : null, receipt?.at ?? null, receipt?.mediaId ?? null, etag,
  ].map(sql).join(",");
  statements.push(`INSERT INTO instagram_posts(id,title,caption,media_url,media_type,media_sha256,category,publish_at,
    state,approved_by,container_id,publish_requested_at,published_at,media_id,media_etag)
    SELECT ${values} WHERE (SELECT enabled FROM instagram_publisher WHERE id=1)=0
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,caption=excluded.caption,media_url=excluded.media_url,
    media_type=excluded.media_type,media_sha256=excluded.media_sha256,category=excluded.category,publish_at=excluded.publish_at,
    state=excluded.state,approved_by=excluded.approved_by,container_id=excluded.container_id,
    publish_requested_at=excluded.publish_requested_at,published_at=excluded.published_at,media_id=excluded.media_id,media_etag=excluded.media_etag;`);
}
writeFileSync(process.argv[2], statements.join("\n") + "\n");
