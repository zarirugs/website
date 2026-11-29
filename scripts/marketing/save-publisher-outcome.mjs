import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { publicationHistory } from "./posting-schedule.mjs";

const branch = "instagram-publisher-status";
const file = "status.json";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function gitObject(args, input) {
  return execFileSync("git", args, { encoding: "utf8", input }).trim();
}

async function readRunHistory() {
  const token = process.env.PUBLISHER_HISTORY_TOKEN;
  const conclusion = process.env.PUBLISHER_RUN_CONCLUSION;
  if (!token || process.env.GITHUB_REF !== "refs/heads/main") return null;

  try {
    const response = await fetch(
      "https://api.github.com/repos/zarirugs/website/actions/workflows/instagram-publish.yml/runs?branch=main&per_page=24",
      {
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${token}`,
          "user-agent": "ZARI-Instagram-Publisher",
        },
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { workflow_runs: runs } = await response.json();
    const currentRun = Number(process.env.GITHUB_RUN_ID);
    // The status writer runs before GitHub marks this job completed.
    return runs.flatMap((run) => {
      const { id, event, created_at } = run;
      if (id === currentRun && ["success", "failure"].includes(conclusion)) {
        return [{ id, event, created_at, status: "completed", conclusion }];
      }
      if (run.status !== "completed") return [];
      return [{ id, event, created_at, status: run.status, conclusion: run.conclusion }];
    }).slice(0, 12);
  } catch (error) {
    console.warn("Could not refresh the saved GitHub workflow history.", error instanceof Error ? error.name : "");
    return null;
  }
}

const outcomeFile = process.env.PUBLISHER_OUTCOME_FILE;
const outcome = outcomeFile && existsSync(outcomeFile) ? JSON.parse(readFileSync(outcomeFile, "utf8")) : null;
const runs = await readRunHistory();
if (!outcome && !runs) process.exit(0);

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
  return { ...details, timestamp: outcome.timestamp, runId: outcome.runId };
}

if (outcome) {
  if (outcome.connection) status.connection = record(status.connection, outcome.connection);
  if (outcome.post) {
    const { id, ...details } = outcome.post;
    status.posts[id] = record(status.posts[id], details);
  }
  if (outcome.queueIssue) {
    status.queue = record(status.queue, { status: "failed", message: outcome.queueIssue });
  } else {
    delete status.queue;
  }
}

if (runs) {
  status.runs = runs;
  status.publishedIds = publicationHistory().map(({ id }) => id);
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
