import "server-only";

const repo = "zarirugs/website";
const raw = `https://raw.githubusercontent.com/${repo}`;
const api = `https://api.github.com/repos/${repo}`;
const workflowUrl = `https://github.com/${repo}/actions/workflows/instagram-publish.yml`;
const receiptPrefix = "refs/tags/instagram-post/";

interface Post {
  id: string;
  status: string;
  caption: string;
  mediaType: string;
  mediaUrl: string;
  publishAt: string;
  contentCategory?: string;
  publishingMode?: string;
}

interface RecordedStatus {
  status: string;
  message?: string;
  timestamp: string;
  runId?: string;
  publishAt?: string;
}

interface PublisherStatus {
  connection?: RecordedStatus;
  queue?: RecordedStatus;
  posts: Record<string, RecordedStatus>;
  runs?: WorkflowRun[];
  publishedIds?: string[];
}

interface WorkflowRun {
  id: number;
  status: string;
  conclusion: string | null;
  event: string;
  created_at: string;
}

class GitHubReadError extends Error {}

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "ZARI-Operations" },
    signal: AbortSignal.timeout(6000),
  });
  if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")) {
    throw new GitHubReadError("GitHub’s API rate limit was reached.");
  }
  if (!response.ok) throw new GitHubReadError(`GitHub returned HTTP ${response.status}.`);
  return response.json() as Promise<T>;
}

async function loadSources() {
  const [queue, policy, receipts, status, workflow] = await Promise.allSettled([
    readJson<{ posts: Post[] }>(`${raw}/main/marketing/queue.json`),
    readJson<{ effectiveFrom: string }>(`${raw}/main/marketing/posting-policy.json`),
    readJson<{ ref: string }[]>(`${api}/git/matching-refs/tags/instagram-post/`),
    readJson<PublisherStatus>(`${raw}/instagram-publisher-status/status.json`),
    readJson<{ workflow_runs: WorkflowRun[] }>(`${api}/actions/workflows/instagram-publish.yml/runs?branch=main&per_page=12`),
  ]);
  const snapshot = status.status === "fulfilled" ? status.value : null;
  const liveRuns = workflow.status === "fulfilled" ? workflow.value.workflow_runs : null;
  return {
    queue: queue.status === "fulfilled" ? queue.value.posts : null,
    effectiveFrom: policy.status === "fulfilled" ? policy.value.effectiveFrom : null,
    receipts: receipts.status === "fulfilled"
      ? new Set(receipts.value.map(({ ref }) => ref.slice(receiptPrefix.length)))
      : snapshot?.publishedIds ? new Set(snapshot.publishedIds) : null,
    status: snapshot,
    runs: liveRuns ?? snapshot?.runs ?? null,
    savedRunsReason: !liveRuns && snapshot?.runs ? historyReadFailure(workflow) : null,
    checkedAt: new Date().toISOString(),
  };
}

function historyReadFailure(result: PromiseSettledResult<unknown>) {
  if (result.status === "rejected" && result.reason instanceof GitHubReadError) {
    return result.reason.message;
  }
  return "GitHub did not respond with live history.";
}

let cached: { expires: number; sources: Awaited<ReturnType<typeof loadSources>> } | undefined;

async function getSources(refresh: boolean) {
  // Cache resolved values within a Worker instance. Each request owns its network I/O.
  if (!refresh && cached && cached.expires > Date.now()) return cached.sources;
  const sources = await loadSources();
  cached = { expires: Date.now() + 60_000, sources };
  return sources;
}

export type PostStatus = "Published" | "Scheduled" | "Overdue" | "Failed" | "Deferred" |
  "Instagram app" | "Needs rescheduling" | "Draft" | "Unverified" | "Processing" | "Cancelled";

function getPostStatus(
  post: Post, attempt: RecordedStatus | undefined,
  receipts: Set<string> | null, effectiveFrom: string | null, now: number,
): PostStatus {
  if (receipts?.has(post.id) || attempt?.status === "published") return "Published";
  if (post.status !== "approved") return "Draft";
  if (!receipts || !effectiveFrom) return "Unverified";
  if (Date.parse(post.publishAt) < Date.parse(effectiveFrom)) return "Needs rescheduling";
  if (post.publishingMode === "instagram-native-music") return "Instagram app";
  if (Date.parse(post.publishAt) > now) return "Scheduled";
  if (attempt?.status === "failed") return "Failed";
  if (attempt?.status === "deferred") return "Deferred";
  return "Overdue";
}

export function isRetryableInstagramPost(status: PostStatus) {
  return status === "Failed" || status === "Overdue" || status === "Deferred";
}

export async function getInstagramDashboard({ refresh = false } = {}) {
  const sources = await getSources(refresh);
  const now = Date.now();
  const posts = sources.queue?.map((post) => {
    const record = sources.status?.posts?.[post.id];
    const attempt = record?.publishAt === post.publishAt ? record : undefined;
    return {
      ...post,
      attempt,
      label: getPostStatus(post, attempt, sources.receipts, sources.effectiveFrom, now),
    };
  });
  return {
    posts: posts ?? null,
    runs: sources.runs,
    savedRunsReason: sources.savedRunsReason,
    checkedAt: sources.checkedAt,
    connection: sources.status?.connection,
    queueIssue: sources.status?.queue,
    unavailable: [
      !sources.queue && "post queue",
      !sources.effectiveFrom && "scheduling policy",
      !sources.receipts && "publication receipts",
      !sources.status && "publisher status",
      !sources.runs && "workflow history",
    ].filter(Boolean),
  };
}

export function instagramRunUrl(id: string | number | undefined) {
  if (!id || !/^\d+$/.test(String(id))) return workflowUrl;
  return `https://github.com/${repo}/actions/runs/${id}`;
}
