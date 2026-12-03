import { NextResponse } from "next/server";
import { expiredAdminSessionCookie, validAdminPassword } from "@/lib/server/auth";
import { resetAdminPassword } from "@/lib/server/admin-password";
import { getDatabase } from "@/lib/server/database";
import { databaseErrorResponse, errorResponse } from "@/lib/server/http";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return errorResponse("Open ZARI Operations to reset your password.", 403);
  const body = await request.json().catch(() => null);
  if (!validAdminPassword(body?.password)) return errorResponse("Use a password between 12 and 128 characters.");
  try {
    if (!(await resetAdminPassword(await getDatabase(), body.token, body.password))) {
      return errorResponse("This reset link is invalid or expired. Request a new link.");
    }
    return NextResponse.json({ updated: true }, {
      headers: { "Cache-Control": "no-store", "Set-Cookie": expiredAdminSessionCookie(request) },
    });
  } catch (error) {
    return databaseErrorResponse(error);
  }
}
