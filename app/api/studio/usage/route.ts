import { NextResponse } from "next/server";
import { getDatabase, isAdminRequest } from "@/lib/server/database";
import { getStudioRuntime } from "@/lib/studio/server";
import { getUsage } from "@/lib/studio/storage";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!await isAdminRequest(request).catch(() => false)) return NextResponse.json({ error: "Not found" }, { status: 404, headers });
  try {
    const { config } = await getStudioRuntime();
    return NextResponse.json(await getUsage(await getDatabase(), config.budget), { headers });
  } catch {
    return NextResponse.json({ error: "Studio usage is unavailable." }, { status: 503, headers });
  }
}
