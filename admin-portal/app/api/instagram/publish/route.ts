import { NextResponse } from "next/server";
import { authenticatedAdminContext } from "@/lib/server/guard";
import { databaseErrorResponse, errorResponse } from "@/lib/server/http";
import {
  getInstagramRuntime,
  InstagramScheduleError,
  requestInstagramRetry,
  rescheduleInstagramPost,
  scheduleInstagramPost,
} from "@/lib/server/instagram-cloudflare";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return errorResponse("Open ZARI Operations for Instagram publishing controls.", 403);
  }

  try {
    const context = await authenticatedAdminContext(request);
    if (!context) return errorResponse("Unauthorised.", 401);
    const { database, admin } = context;
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return errorResponse("Choose an Instagram publishing action.");
    const data = body as Record<string, unknown>;
    const runtime = await getInstagramRuntime(database);
    if (!runtime?.enabled) return errorResponse("The Cloudflare publisher is awaiting activation.", 503);
    const { action, postId } = data;
    if (action === "check") {
      await database.prepare("UPDATE instagram_publisher SET check_requested=1 WHERE id=1").run();
    } else if (action === "retry" && postId === undefined) {
      await requestInstagramRetry(database);
    } else if (action === "schedule") {
      await scheduleInstagramPost(database, admin.id, data);
    } else if (typeof postId === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(postId) && postId.length <= 120) {
      if (action === "retry") await requestInstagramRetry(database, postId);
      else if (action === "reschedule") await rescheduleInstagramPost(database, postId, data.publishAt);
      else return errorResponse("Choose an Instagram publishing action.");
    } else {
      return errorResponse("Choose a valid post.");
    }
    return NextResponse.json({ accepted: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof InstagramScheduleError) return errorResponse(error.message, error.status);
    return databaseErrorResponse(error);
  }
}
