import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/server/database";
import { authenticatedAdminContext } from "@/lib/server/guard";
import { databaseErrorResponse, errorResponse } from "@/lib/server/http";
import { instagramServiceActor } from "@/lib/server/instagram-service-auth";
import {
  cancelSocialPost,
  editSocialPost,
  getFacebookRuntime,
  getInstagramRuntime,
  getInstagramServiceQueue,
  InstagramScheduleError,
  publishingDestination,
  requestSocialRetry,
  rescheduleInstagramPost,
  scheduleSocialPost,
} from "@/lib/server/instagram-cloudflare";

const responseHeaders = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const platform = params.get("platform") ?? "instagram";
  if (platform !== "instagram" && platform !== "facebook") return errorResponse("Choose Instagram or Facebook.");
  const scope = platform === "facebook" ? "queue:facebook:read" : "queue:read";
  if (!(await instagramServiceActor(request, scope))) return errorResponse("Unauthorised.", 401);
  const title = params.get("title");
  if (title && title.length > 120) return errorResponse("Choose a title up to 120 characters.");
  try {
    return NextResponse.json(await getInstagramServiceQueue(await getDatabase(), title, platform), { headers: responseHeaders });
  } catch (error) {
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const service = request.headers.has("authorization");
  if (!service && request.headers.get("origin") !== new URL(request.url).origin) {
    return errorResponse("Open ZARI Operations for publishing controls.", 403);
  }

  try {
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return errorResponse("Choose a publishing action.");
    const data = body as Record<string, unknown>;
    const { action, postId } = data;
    const destination = publishingDestination(data.destination);
    const scope = destination === "instagram" ? "queue:schedule" : "queue:facebook:schedule";
    const actor = service ? await instagramServiceActor(request, scope) : null;
    const context = service ? null : await authenticatedAdminContext(request);
    const approvedBy = actor ?? context?.admin.id;
    if (!approvedBy) return errorResponse("Unauthorised.", 401);
    const database = context?.database ?? await getDatabase();
    if (service && action !== "schedule") return errorResponse("This service account can only schedule new posts.", 403);
    const requestId = request.headers.get("idempotency-key");
    if (service && (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId))) {
      return errorResponse("Provide a UUID in Idempotency-Key when scheduling a post.");
    }
    if (destination !== "facebook" && !(await getInstagramRuntime(database))?.enabled) {
      return errorResponse("The Instagram publisher is awaiting activation.", 503);
    }
    if (action === "schedule") {
      if (destination !== "instagram" && (await getFacebookRuntime(database))?.connection !== "connected") {
        return errorResponse("Connect the Facebook Page before scheduling to Facebook.", 503);
      }
      const postIds = await scheduleSocialPost(database, approvedBy, data, destination, service ? requestId ?? undefined : undefined);
      return NextResponse.json({ accepted: true, postId: postIds.instagram ?? postIds.facebook, postIds },
        { status: 202, headers: responseHeaders });
    }
    if (destination === "both") return errorResponse("Choose one destination to manage a scheduled post.");
    if (action === "check") {
      const publisher = destination === "instagram" ? "instagram_publisher" : "facebook_publisher";
      await database.prepare(`UPDATE ${publisher} SET check_requested=1 WHERE id=1`).run();
    } else if (action === "retry" && postId === undefined && destination === "instagram") {
      await requestSocialRetry(database, destination);
    } else if (typeof postId === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(postId) && postId.length <= 120) {
      if (action === "retry") await requestSocialRetry(database, destination, postId);
      else if (action === "reschedule" && destination === "instagram") await rescheduleInstagramPost(database, postId, data.publishAt);
      else if (action === "edit") await editSocialPost(database, postId, destination, data);
      else if (action === "cancel") await cancelSocialPost(database, postId, destination);
      else return errorResponse("Choose a publishing action.");
    } else {
      return errorResponse("Choose a valid post.");
    }
    return NextResponse.json({ accepted: true }, { status: 202, headers: responseHeaders });
  } catch (error) {
    if (error instanceof InstagramScheduleError) return errorResponse(error.message, error.status);
    return databaseErrorResponse(error);
  }
}
