import { NextResponse } from "next/server";

import { authenticatedAdminContext } from "@/lib/server/guard";
import { errorResponse } from "@/lib/server/http";
import { getInstagramDashboard, isRetryableInstagramPost } from "@/lib/server/instagram";
import { dispatchInstagram, getInstagramDispatchApp } from "@/lib/server/instagram-dispatch";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return errorResponse("Open ZARI Operations to request a publishing retry.", 403);
  }

  try {
    const context = await authenticatedAdminContext(request);
    if (!context) return errorResponse("Unauthorised.", 401);

    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return errorResponse("Choose an Instagram post or connection check.");
    const { action, postId } = body as { action?: unknown; postId?: unknown };
    const check = action === "check" && postId === undefined;
    if (!check && (action !== "retry" || typeof postId !== "string" ||
        postId.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(postId))) {
      return errorResponse("Choose an Instagram post or connection check.");
    }

    const app = await getInstagramDispatchApp();
    if (!app) return errorResponse("The ZARI GitHub publishing connection needs setup.", 503);

    if (typeof postId === "string") {
      const dashboard = await getInstagramDashboard({ refresh: true });
      if (!dashboard.posts) return errorResponse("The Instagram queue is temporarily unavailable.", 503);
      const post = dashboard.posts.find((entry) => entry.id === postId);
      if (!post) return errorResponse("Instagram post not found.", 404);
      if (post.label === "Unverified") {
        return errorResponse("The publication status is temporarily unavailable.", 503);
      }
      if (!isRetryableInstagramPost(post.label)) {
        return errorResponse("This post cannot be retried in its current status.", 409);
      }
    }

    const runId = await dispatchInstagram(app, typeof postId === "string" ? postId : null);
    return NextResponse.json({ runId }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch {
    return errorResponse("Could not confirm the workflow request. Check Recent workflow runs before trying again.", 502);
  }
}
