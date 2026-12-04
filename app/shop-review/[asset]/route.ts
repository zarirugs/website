import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string }> }) {
  const preview = process.env.ZARI_SHOP_PREVIEW_FILE;
  if (process.env.NODE_ENV !== "development" || !preview) return new Response(null, { status: 404 });
  const { asset } = await params;
  if (!/^zr-\d{3}-[a-z-]+-s1-\d{3,4}\.webp$/.test(asset)) return new Response(null, { status: 404 });
  try {
    const data = await readFile(path.join(path.dirname(path.resolve(preview)), "media", asset));
    return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600" } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
