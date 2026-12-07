import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import AdminShell from "@/components/AdminShell";
import layout from "@/components/workspace.module.css";
import { getAuthenticatedAdmin } from "@/lib/server/auth";
import { getDatabase } from "@/lib/server/database";
import { getInstagramDashboard, instagramRunUrl, type PostStatus } from "@/lib/server/instagram";
import { getCloudflareInstagramDashboard, getFacebookRuntime, getInstagramRuntime } from "@/lib/server/instagram-cloudflare";
import PublishAction from "./PublishAction";
import ScheduleForm from "./ScheduleForm";
import styles from "./instagram.module.css";

export const metadata = { title: "Social publishing | ZARI Operations" };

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
  cancelled: "Cancelled",
  all: "All posts",
} as const;

type CloudflarePost = Awaited<ReturnType<typeof getCloudflareInstagramDashboard>>["posts"][number];
type LegacyPost = NonNullable<Awaited<ReturnType<typeof getInstagramDashboard>>["posts"]>[number];
type Post = CloudflarePost | LegacyPost;

function DateTime({ value }: { value: string }) {
  return <time dateTime={value}>{date.format(new Date(value))} · {time.format(new Date(value))} IST</time>;
}

function matches(post: Post, filter: keyof typeof filters) {
  switch (filter) {
    case "scheduled": return post.label === "Scheduled" || post.label === "Instagram app";
    case "attention": return attention.has(post.label);
    case "published": return post.label === "Published";
    case "cancelled": return post.label === "Cancelled";
    case "all": return true;
    default: return post.label === "Scheduled" || post.label === "Processing" || post.label === "Instagram app" || attention.has(post.label);
  }
}

function PostCard({ post }: { post: Post }) {
  const isCloudflare = "title" in post;
  const platform = isCloudflare && post.platform === "facebook" ? "Facebook" : "Instagram";
  const name = isCloudflare ? post.title : post.id.replace(/^\d{4}-\d{2}-\d{2}-/, "").replaceAll("-", " ");
  const hasIssue = attention.has(post.label);
  const attempt = !isCloudflare ? post.attempt : undefined;
  const publishedAt = isCloudflare ? post.publishedAt : attempt?.status === "published" ? attempt.timestamp : null;
  const message = isCloudflare ? post.lastError : attempt?.message;
  const mediaUrl = /^https:\/\//i.test(post.mediaUrl) ? post.mediaUrl : null;
  return (
    <article className={styles.post}>
      <div className={styles.postHeading}>
        <div>
          <p className={styles.postType}>{platform} · {post.mediaType === "REELS" ? "Reel" : "Photo"}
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
        {post.label === "Published" && publishedAt && (
          <div><dt>Published</dt><dd><DateTime value={publishedAt} /></dd></div>
        )}
      </dl>
      {message && (post.label === "Failed" || post.label === "Deferred") && (
        <div className={styles.issue}>
          <p>{message}</p>
          {attempt && <a href={instagramRunUrl(attempt.runId)}>View workflow log</a>}
        </div>
      )}
      {post.label === "Instagram app" && <p className={styles.note}>Uses Instagram’s native scheduler for music.</p>}
      <details className={styles.caption}>
        <summary>Caption</summary>
        <p>{post.caption}</p>
      </details>
      {mediaUrl && <a className={styles.media} href={mediaUrl} target="_blank" rel="noreferrer">View media ↗</a>}
      {isCloudflare && post.publishedUrl && <a className={styles.media} href={post.publishedUrl} target="_blank" rel="noreferrer">View Facebook post ↗</a>}
      {isCloudflare && post.canRetry && <PublishAction postId={post.id} platform={post.platform} />}
      {isCloudflare && post.canEdit && (
        <>
          <ScheduleForm post={post} />
          <PublishAction postId={post.id} action="cancel" platform={post.platform} />
        </>
      )}
    </article>
  );
}

export default async function InstagramPage({ searchParams }: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const requestHeaders = await headers();
  const database = await getDatabase();
  const admin = await getAuthenticatedAdmin(
    new Request("https://admin.zarirugs.com", { headers: { cookie: requestHeaders.get("cookie") ?? "" } }),
    database,
  );
  if (!admin) redirect("/login?next=instagram");

  const [{ filter }, runtime, facebook] = await Promise.all([searchParams, getInstagramRuntime(database), getFacebookRuntime(database)]);
  const instagramReady = Boolean(runtime?.enabled);
  const facebookReady = facebook?.connection === "connected";
  const cloudflare = instagramReady || facebookReady || facebook?.checked_at ? await getCloudflareInstagramDashboard(database) : null;
  const dashboard = cloudflare ? null : await getInstagramDashboard();
  const queue = cloudflare?.posts ?? dashboard?.posts;
  const checkedAt = instagramReady ? runtime?.last_tick : facebook?.checked_at ?? dashboard?.checkedAt;
  const selected = filter && Object.hasOwn(filters, filter) ? filter as keyof typeof filters : "active";
  const posts = queue?.filter((post) => matches(post, selected)).sort((a, b) => {
    const dates = Date.parse(a.publishAt) - Date.parse(b.publishAt);
    return selected === "published" || selected === "cancelled" || selected === "all" ? -dates : dates;
  });

  return (
    <AdminShell admin={admin} active="instagram">
      <header className={layout.header}>
        <div>
          <h1>Social publishing</h1>
          <p className={layout.intro}>All times in India Standard Time</p>
        </div>
        <div className={layout.headerActions}>
          {instagramReady && <><PublishAction /><PublishAction action="check" /></>}
          <PublishAction action="check" platform="facebook" />
        </div>
      </header>

      {cloudflare && runtime && (
        <>
          <p className={runtime.connection_error ? styles.notice : styles.note} role="status">
            Instagram {runtime.connection === "connected" ? "connected" : runtime.connection === "pending" ? "connection pending" : "connection needs attention"}.
            {runtime.connection_error && <> {runtime.connection_error}</>}
            {runtime.expires_at && <> Token expires <DateTime value={runtime.expires_at} />.</>}
          </p>
        </>
      )}
      <p className={facebook?.connection_error ? styles.notice : styles.note} role="status">
        {facebookReady ? `Facebook connected${facebook.page_name ? ` · ${facebook.page_name}` : ""}.` : facebook?.connection_error ? "Facebook connection needs attention." : "Facebook Page connection pending."}
        {facebook?.connection_error && <> {facebook.connection_error}</>}
      </p>
      {(instagramReady || facebookReady) && <ScheduleForm instagramReady={instagramReady} facebookReady={facebookReady} />}
      {!cloudflare && <p className={styles.notice} role="status">
        Cloudflare publisher setup is in progress.
        {runtime?.connection === "connected" && <> Instagram is connected.</>}
        {runtime?.connection_error && <> {runtime.connection_error}</>}
        {runtime?.last_tick && <> Last worker check <DateTime value={runtime.last_tick} />.</>}
      </p>}
      {dashboard && dashboard.unavailable.length > 0 && (
        <p className={styles.notice} role="status">Couldn’t load {dashboard.unavailable.join(", ")} from GitHub. Refresh in a minute to try again.</p>
      )}
      {dashboard?.connection?.status === "failed" && (
        <section className={styles.connection} aria-labelledby="connection-heading">
          <h2 id="connection-heading">Instagram connection failed</h2>
          <p>{dashboard.connection.message}</p>
          <a href={instagramRunUrl(dashboard.connection.runId)}>View connection error ↗</a>
        </section>
      )}
      {dashboard?.queueIssue && (
        <p className={styles.notice}>{dashboard.queueIssue.message} <a href={instagramRunUrl(dashboard.queueIssue.runId)}>View workflow log</a></p>
      )}

      <section aria-labelledby="posts-heading">
        <div className={styles.sectionHeading}>
          <h2 id="posts-heading">Posts</h2>
          {checkedAt && <span className={styles.note}>Checked <DateTime value={checkedAt} /></span>}
        </div>
        {queue && (
          <>
            <nav className={styles.filters} aria-label="Filter posts">
              {(Object.keys(filters) as (keyof typeof filters)[]).map((key) => (
                <Link href={key === "active" ? route : `${route}?filter=${key}`} key={key}
                  aria-current={selected === key ? "page" : undefined} prefetch={false}>
                  {filters[key]} <span>{queue.filter((post) => matches(post, key)).length}</span>
                </Link>
              ))}
            </nav>
            {posts?.length ? (
              <div className={styles.posts}>{posts.map((post) => <PostCard key={post.id} post={post} />)}</div>
            ) : <p className={styles.empty}>No posts in this view.</p>}
          </>
        )}
      </section>

      {cloudflare && (
        <section className={styles.activity} aria-labelledby="activity-heading">
          <div className={styles.sectionHeading}><h2 id="activity-heading">Publishing activity</h2></div>
          <ul className={styles.runs}>
            {cloudflare.events.map((event) => (
              <li key={event.id}>
                <div><DateTime value={event.happened_at} />
                  <span className={styles.note}>{event.platform === "facebook" ? "Facebook · " : "Instagram · "}{event.title ?? "Connection"}{event.message && <> · {event.message}</>}</span>
                </div>
                <span className={styles.badge} data-tone={event.state === "failed" ? "alert" : "neutral"}>{event.state}</span>
              </li>
            ))}
          </ul>
          {!cloudflare.events.length && <p className={styles.empty}>No publishing activity yet.</p>}
        </section>
      )}
      {dashboard?.runs && (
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
