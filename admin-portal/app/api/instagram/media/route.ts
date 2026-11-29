import { NextResponse } from "next/server";
import { authenticatedAdminContext } from "@/lib/server/guard";
import { databaseErrorResponse, errorResponse, requiredText } from "@/lib/server/http";
import { getInstagramRuntime } from "@/lib/server/instagram-cloudflare";
import { getMediaBucket } from "@/lib/server/media";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return errorResponse("Open ZARI Operations to upload media.", 403);
  try {
    const context = await authenticatedAdminContext(request);
    if (!context) return errorResponse("Unauthorised.", 401);
    if (!(await getInstagramRuntime(context.database))?.enabled) return errorResponse("The Cloudflare publisher is awaiting activation.", 503);
    const form = await request.formData();
    const file = form.get("file");
    const title = requiredText(form.get("title"), 120);
    if (!(file instanceof File) || !title) return errorResponse("Choose a JPEG or MP4 and enter a post title.");
    const video = file.type === "video/mp4";
    if ((!video && file.type !== "image/jpeg") || file.size < 1 || file.size > (video ? 50 : 8) * 1024 * 1024) {
      return errorResponse("Upload a JPEG up to 8 MB or an MP4 up to 50 MB.");
    }
    const id = crypto.randomUUID();
    const key = `media/${id}.${video ? "mp4" : "jpg"}`;
    const bucket = await getMediaBucket();
    await bucket.put(key, file.stream(), { httpMetadata: {
      contentType: file.type,
      cacheControl: "public, max-age=31536000, immutable",
    } });
    try {
      await context.database.prepare(`INSERT INTO media_assets (id,name,source_type,object_key,media_kind)
        VALUES (?,?,'upload',?,?)`).bind(id, title, key, video ? "video" : "image").run();
    } catch (error) {
      await bucket.delete(key);
      throw error;
    }
    return NextResponse.json({ mediaUrl: `https://zarirugs.com/api/media/${id}` }, { status: 201 });
  } catch (error) {
    return databaseErrorResponse(error);
  }
}
