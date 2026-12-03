import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/server/database";
import { authenticatedAdminContext } from "@/lib/server/guard";
import { databaseErrorResponse, errorResponse } from "@/lib/server/http";
import { instagramServiceActor } from "@/lib/server/instagram-service-auth";
import {
  cancelInstagramPost,
  editInstagramPost,
  getInstagramRuntime,
  getInstagramServiceQueue,
  InstagramScheduleError,
  requestInstagramRetry,
  rescheduleInstagramPost,
  scheduleInstagramPost,
} from "@/lib/server/instagram-cloudflare";

const responseHeaders = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!(await instagramServiceActor(request, "queue:read"))) return errorResponse("Unauthorised.", 401);
  const title = new URL(request.url).searchParams.get("title");
  if (title && title.length > 120) return errorResponse("Choose a title up to 120 characters.");
  try {
    return NextResponse.json(await getInstagramServiceQueue(await getDatabase(), title), { headers: responseHeaders });
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const service = request.headers.has("authorization");
  if (!service && request.headers.get("origin") !== new URL(request.url).origin) {
    return errorResponse("Open ZARI Operations for Instagram publishing controls.", 403);
  }

  try {
    const actor = service ? await instagramServiceActor(request, "queue:schedule") : null;
    const context = service ? null : await authenticatedAdminContext(request);
    const approvedBy = actor ?? context?.admin.id;
    if (!approvedBy) return errorResponse("Unauthorised.", 401);
    const database = context?.database ?? await getDatabase();
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return errorResponse("Choose an Instagram publishing action.");
    const data = body as Record<string, unknown>;
    const { action, postId } = data;
    if (service && action !== "schedule") return errorResponse("This service account can only schedule new posts.", 403);
    const requestId = request.headers.get("idempotency-key");
    if (service && (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId))) {
      return errorResponse("Provide a UUID in Idempotency-Key when scheduling a post.");
    }
    const runtime = await getInstagramRuntime(database);
    if (!runtime?.enabled) return errorResponse("The Cloudflare publisher is awaiting activation.", 503);
    if (action === "check") {
      await database.prepare("UPDATE instagram_publisher SET check_requested=1 WHERE id=1").run();
    } else if (action === "retry" && postId === undefined) {
      await requestInstagramRetry(database);
    } else if (action === "schedule") {
      const id = await scheduleInstagramPost(database, approvedBy, data, service ? requestId ?? undefined : undefined);
      return NextResponse.json({ accepted: true, postId: id }, { status: 202, headers: responseHeaders });
    } else if (typeof postId === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(postId) && postId.length <= 120) {
      if (action === "retry") await requestInstagramRetry(database, postId);
      else if (action === "reschedule") await rescheduleInstagramPost(database, postId, data.publishAt);
      else if (action === "edit") await editInstagramPost(database, postId, data);
      else if (action === "cancel") await cancelInstagramPost(database, postId);
      else return errorResponse("Choose an Instagram publishing action.");
    } else {
      return errorResponse("Choose a valid post.");
    }
    return NextResponse.json({ accepted: true }, { status: 202, headers: responseHeaders });
  } catch (error) {
    if (error instanceof InstagramScheduleError) return errorResponse(error.message, error.status);
    return databaseErrorResponse(error);
  }
}
