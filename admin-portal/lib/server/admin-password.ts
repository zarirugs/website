import { createPasswordRecord } from "@/lib/server/auth";
import { bytesToBase64Url, sha256 } from "@/lib/server/crypto";
import type { D1Database } from "@/lib/server/d1";

const resetLifetime = 30 * 60 * 1000;
const resetCooldown = 5 * 60 * 1000;
const resetTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export async function issuePasswordReset(database: D1Database, email: string) {
  const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  const [, inserted] = await database.batch([
    database.prepare(`DELETE FROM admin_password_resets WHERE expires_at <= ?
      AND admin_id = (SELECT id FROM admin_users WHERE email = ?)`).bind(now, email),
    database.prepare(`INSERT INTO admin_password_resets (token_hash, admin_id, requested_at, expires_at)
      SELECT ?, id, ?, ? FROM admin_users WHERE email = ?
      AND NOT EXISTS (SELECT 1 FROM admin_password_resets WHERE admin_id = admin_users.id AND requested_at > ?)
      RETURNING admin_id`).bind(await sha256(token), now, now + resetLifetime, email, now - resetCooldown),
  ]);
  return inserted.results.length ? token : null;
}

export async function resetAdminPassword(database: D1Database, token: unknown, newPassword: string) {
  if (typeof token !== "string" || !resetTokenPattern.test(token)) return false;
  const hash = await sha256(token);
  const reset = await database.prepare("SELECT admin_id FROM admin_password_resets WHERE token_hash = ? AND expires_at > ?")
    .bind(hash, Date.now()).first();
  if (!reset) return false;
  const { passwordHash, passwordSalt } = await createPasswordRecord(newPassword);
  return Boolean(await database.prepare(`UPDATE admin_users SET password_hash = ?, password_salt = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = (SELECT admin_id FROM admin_password_resets WHERE token_hash = ? AND expires_at > ?)
    RETURNING id`).bind(passwordHash, passwordSalt, hash, Date.now()).first());
}

export async function changeAdminPassword(
  database: D1Database, adminId: string, checkedPasswordHash: string, newPassword: string,
) {
  const { passwordHash, passwordSalt } = await createPasswordRecord(newPassword);
  return Boolean(await database.prepare(`UPDATE admin_users SET password_hash = ?, password_salt = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND password_hash = ? RETURNING id`)
    .bind(passwordHash, passwordSalt, adminId, checkedPasswordHash).first());
}
