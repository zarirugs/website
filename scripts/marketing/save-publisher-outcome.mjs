import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const branch = "instagram-publisher-status";
const file = "status.json";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function gitObject(args, input) {
  return execFileSync("git", args, { encoding: "utf8", input }).trim();
}

const outcomeFile = process.env.PUBLISHER_OUTCOME_FILE;
if (!outcomeFile || !existsSync(outcomeFile)) process.exit(0);
const { timestamp, runId, post, connection, queueIssue } = JSON.parse(readFileSync(outcomeFile, "utf8"));

const remote = spawnSync("git", ["ls-remote", "--exit-code", "origin", `refs/heads/${branch}`], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
if (![0, 2].includes(remote.status)) throw new Error("Could not locate the publisher status branch.");

const parent = remote.status === 0 ? remote.stdout.trim().split(/\s+/)[0] : null;
if (parent) git("fetch", "--no-tags", "origin", `refs/heads/${branch}`);
const status = parent ? JSON.parse(git("show", `${parent}:${file}`)) : { posts: {} };
const previous = JSON.stringify(status);

function record(current, details) {
  // Preserve the first occurrence of repeated errors and use the run list for retry history.
  if (current?.status === details.status && current?.message === details.message &&
      current?.publishAt === details.publishAt) return current;
  return { ...details, timestamp, runId };
}

if (connection) status.connection = record(status.connection, connection);
if (post) {
  const { id, ...details } = post;
  status.posts[id] = record(status.posts[id], details);
}
if (queueIssue) {
  status.queue = record(status.queue, { status: "failed", message: queueIssue });
} else {
  delete status.queue;
}

if (JSON.stringify(status) !== previous) {
  const blob = gitObject(["hash-object", "-w", "--stdin"], JSON.stringify(status, null, 2) + "\n");
  const tree = gitObject(["mktree"], `100644 blob ${blob}\t${file}\n`);
  const commit = git(
    "-c", "user.name=github-actions[bot]",
    "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "-c", "commit.gpgsign=false",
    "commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", "Record Instagram publisher status",
  );
  git("push", "origin", `${commit}:refs/heads/${branch}`);
}
