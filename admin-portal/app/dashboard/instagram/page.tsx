import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import AdminShell from "@/components/AdminShell";
import layout from "@/components/workspace.module.css";
import { getAuthenticatedAdmin } from "@/lib/server/auth";
import { getDatabase } from "@/lib/server/database";
import { getInstagramDashboard, instagramRunUrl, isRetryableInstagramPost, type PostStatus } from "@/lib/server/instagram";
import { getInstagramDispatchApp } from "@/lib/server/instagram-dispatch";
import PublishAction from "./PublishAction";
import styles from "./instagram.module.css";

export const metadata = { title: "Instagram | ZARI Operations" };

const date = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const time = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const route = "/dashboard/instagram";
const attention = new Set<PostStatus>(["Failed", "Deferred", "Overdue", "Unverified"]);
const filters = {
  active: "Active",
  scheduled: "Scheduled",
  attention: "Needs attention",
  published: "Published",
  all: "All posts",
} as const;

type Post = NonNullable<Awaited<ReturnType<typeof getInstagramDashboard>>["posts"]>[number];

function DateTime({ value }: { value: string }) {
  return <time dateTime={value}>{date.format(new Date(value))} · {time.format(new Date(value))} IST</time>;
}

function matches(post: Post, filter: keyof typeof filters) {
  switch (filter) {
    case "scheduled": return post.label === "Scheduled" || post.label === "Instagram app";
    case "attention": return attention.has(post.label);
    case "published": return post.label === "Published";
    case "all": return true;
    default: return post.label === "Scheduled" || post.label === "Instagram app" || attention.has(post.label);
  }
}

function PostCard({ post, canDispatch }: { post: Post; canDispatch: boolean }) {
  const name = post.id.replace(/^\d{4}-\d{2}-\d{2}-/, "").replaceAll("-", " ");
  const hasIssue = attention.has(post.label);
  const attempt = post.attempt;
  const message = (post.label === "Failed" || post.label === "Deferred") && attempt?.message;
  const mediaUrl = /^https:\/\//i.test(post.mediaUrl) ? post.mediaUrl : null;
  return (
    <article className={styles.post}>
      <div className={styles.postHeading}>
        <div>
          <p className={styles.postType}>{post.mediaType === "REELS" ? "Reel" : "Photo"}
            {post.contentCategory && <> · {post.contentCategory}</>}
          </p>
          <h3>{name}</h3>
        </div>
        <span className={styles.badge} data-tone={hasIssue ? "alert" : post.label === "Published" ? "ok" : "neutral"}>
          {post.label}
        </span>
      </div>
      <dl className={styles.dates}>
        <div><dt>Scheduled for</dt><dd><DateTime value={post.publishAt} /></dd></div>
        {post.label === "Published" && attempt?.status === "published" && (
          <div><dt>Publication recorded</dt><dd><DateTime value={attempt.timestamp} /></dd></div>
        )}
      </dl>
      {message && attempt && (
        <div className={styles.issue}>
          <p>{message}</p>
          <p>Recorded <DateTime value={attempt.timestamp} /></p>
          <a href={instagramRunUrl(attempt.runId)}>View workflow log</a>
        </div>
      )}
      {post.label === "Instagram app" && <p className={styles.note}>Uses Instagram’s native scheduler for music.</p>}
      <details className={styles.caption}>
        <summary>Caption</summary>
        <p>{post.caption}</p>
      </details>
      {mediaUrl && <a className={styles.media} href={mediaUrl} target="_blank" rel="noreferrer">View media ↗</a>}
      {canDispatch && isRetryableInstagramPost(post.label) && <PublishAction postId={post.id} />}
    </article>
  );
}

export default async function InstagramPage({ searchParams }: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const requestHeaders = await headers();
  const admin = await getAuthenticatedAdmin(
    new Request("https://admin.zarirugs.com", { headers: { cookie: requestHeaders.get("cookie") ?? "" } }),
    await getDatabase(),
  );
  if (!admin) redirect("/login?next=instagram");

  const [{ filter }, dashboard, dispatchApp] = await Promise.all([
    searchParams, getInstagramDashboard(), getInstagramDispatchApp(),
  ]);
  const selected = filter && Object.hasOwn(filters, filter) ? filter as keyof typeof filters : "active";
  const posts = dashboard.posts?.filter((post) => matches(post, selected)).sort((a, b) => {
    const dates = Date.parse(a.publishAt) - Date.parse(b.publishAt);
    return selected === "published" || selected === "all" ? -dates : dates;
  });

  return (
    <AdminShell admin={admin} active="instagram">
      <header className={layout.header}>
        <div>
          <h1>Instagram publishing</h1>
          <p className={layout.intro}>@zarirugs · All times in India Standard Time</p>
        </div>
        {dispatchApp && <PublishAction />}
      </header>

      {!dispatchApp && (
        <p className={styles.notice} role="status">Publishing retries require a GitHub App connection.</p>
      )}
      {dashboard.unavailable.length > 0 && (
        <p className={styles.notice} role="status">Couldn’t load {dashboard.unavailable.join(", ")} from GitHub. Refresh in a minute to try again.</p>
      )}
      {dashboard.connection?.status === "failed" && (
        <section className={styles.connection} aria-labelledby="connection-heading">
          <h2 id="connection-heading">Instagram connection failed</h2>
          <p>{dashboard.connection.message}</p>
          <a href={instagramRunUrl(dashboard.connection.runId)}>View connection error ↗</a>
        </section>
      )}
      {dashboard.queueIssue && (
        <p className={styles.notice}>{dashboard.queueIssue.message} <a href={instagramRunUrl(dashboard.queueIssue.runId)}>View workflow log</a></p>
      )}

      <section aria-labelledby="posts-heading">
        <div className={styles.sectionHeading}>
          <h2 id="posts-heading">Posts</h2>
          <span className={styles.note}>Checked <DateTime value={dashboard.checkedAt} /></span>
        </div>
        {dashboard.posts && (
          <>
            <nav className={styles.filters} aria-label="Filter Instagram posts">
              {(Object.keys(filters) as (keyof typeof filters)[]).map((key) => (
                <Link href={key === "active" ? route : `${route}?filter=${key}`} key={key}
                  aria-current={selected === key ? "page" : undefined} prefetch={false}>
                  {filters[key]} <span>{dashboard.posts?.filter((post) => matches(post, key)).length}</span>
                </Link>
              ))}
            </nav>
            {posts?.length ? (
              <div className={styles.posts}>{posts.map((post) => <PostCard key={post.id} post={post} canDispatch={Boolean(dispatchApp)} />)}</div>
            ) : <p className={styles.empty}>No posts in this view.</p>}
          </>
        )}
      </section>

      {dashboard.runs && (
        <section className={styles.activity} aria-labelledby="activity-heading">
          <div className={styles.sectionHeading}><h2 id="activity-heading">Recent workflow runs</h2></div>
          {dashboard.savedRunsReason && (
            <p className={styles.note}>Showing saved workflow history. {dashboard.savedRunsReason}</p>
          )}
          <ul className={styles.runs}>
            {dashboard.runs.map((run) => {
              const result = run.conclusion ?? run.status;
              return (
                <li key={run.id}>
                  <div>
                    <DateTime value={run.created_at} />
                    <span className={styles.note}>
                      {run.event === "push" ? "Connection check" : run.event === "schedule" ? "Automatic check" : "Manual run"}
                    </span>
                  </div>
                  <span className={styles.badge} data-tone={result === "failure" ? "alert" : result === "success" ? "ok" : "neutral"}>
                    {result === "success" ? "Completed" : result.replaceAll("_", " ")}
                  </span>
                  <a href={instagramRunUrl(run.id)}>View run ↗</a>
                </li>
              );
            })}
          </ul>
          {!dashboard.runs.length && <p className={styles.empty}>No workflow runs yet.</p>}
        </section>
      )}
    </AdminShell>
  );
}
