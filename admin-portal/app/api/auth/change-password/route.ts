import { NextResponse } from "next/server";
import { expiredAdminSessionCookie, findAdminByEmail, passwordMatches, validAdminPassword } from "@/lib/server/auth";
import { changeAdminPassword } from "@/lib/server/admin-password";
import { authenticatedAdminContext } from "@/lib/server/guard";
import { databaseErrorResponse, errorResponse } from "@/lib/server/http";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return errorResponse("Open ZARI Operations to change your password.", 403);
  try {
    const context = await authenticatedAdminContext(request);
    if (!context) return errorResponse("Your session has expired. Sign in again to change your password.", 401);
    const body = await request.json().catch(() => null);
    const current = body?.currentPassword;
    const password = body?.password;
    if (typeof current !== "string" || !current || current.length > 128) return errorResponse("Enter your current password.");
    if (!validAdminPassword(password)) return errorResponse("Use a password between 12 and 128 characters.");
    if (current === password) return errorResponse("Choose a different password.");

    const { admin, database } = context;
    const account = await findAdminByEmail(database, admin.email);
    if (!account || !(await passwordMatches(current, account.password_hash, account.password_salt))) {
      return errorResponse("Your current password is incorrect.", 400);
    }
    if (!(await changeAdminPassword(database, admin.id, account.password_hash, password))) {
      return errorResponse("The password has changed. Sign in again to continue.", 409);
    }
    return NextResponse.json({ updated: true }, {
      headers: { "Cache-Control": "no-store", "Set-Cookie": expiredAdminSessionCookie(request) },
    });
  } catch (error) {
    return databaseErrorResponse(error);
  }
}
