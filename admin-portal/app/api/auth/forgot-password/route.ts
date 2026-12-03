import { NextResponse } from "next/server";
import { issuePasswordReset } from "@/lib/server/admin-password";
import { getDatabase, queuePasswordResetEmail } from "@/lib/server/database";
import { databaseErrorResponse, errorResponse } from "@/lib/server/http";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return errorResponse("Open ZARI Operations to reset your password.", 403);
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return errorResponse("Enter a valid email address.");

  try {
    const token = await issuePasswordReset(await getDatabase(), email);
    if (token) {
      await queuePasswordResetEmail(email, token).catch(() => {
        console.error(JSON.stringify({ event: "admin_password_reset_email_unavailable" }));
      });
    }
    return NextResponse.json({ accepted: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return databaseErrorResponse(error);
  }
}
