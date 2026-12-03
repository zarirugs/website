import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { D1Database } from "@/lib/server/d1";

type RuntimeEnvironment = {
  ZARI_DB?: D1Database;
  ADMIN_BOOTSTRAP_TOKEN?: string;
  ADMIN_PASSWORD_EMAIL?: {
    send(message: { from: { email: string; name: string }; to: string; subject: string; text: string }): Promise<unknown>;
  };
};

export async function getDatabase(): Promise<D1Database> {
  const { env } = await getCloudflareContext({ async: true });
  const database = (env as RuntimeEnvironment).ZARI_DB;
  if (!database) {
    throw new Error("ZARI_DB is not configured for the admin Worker.");
  }
  return database;
}

export async function getBootstrapToken() {
  const { env } = await getCloudflareContext({ async: true });
  return (env as RuntimeEnvironment).ADMIN_BOOTSTRAP_TOKEN ?? process.env.ADMIN_BOOTSTRAP_TOKEN;
}

export async function queuePasswordResetEmail(email: string, token: string) {
  const { env, ctx } = await getCloudflareContext({ async: true });
  const binding = (env as RuntimeEnvironment).ADMIN_PASSWORD_EMAIL;
  const resetUrl = new URL("https://admin.zarirugs.com/reset-password");
  resetUrl.hash = token;
  if (!binding) throw new Error("ADMIN_PASSWORD_EMAIL is not configured.");
  ctx.waitUntil(
    binding.send({
      from: { email: "no-reply@zarirugs.com", name: "ZARI Operations" },
      to: email,
      subject: "Reset your ZARI Operations password",
      text: `Use this link to reset your password:\n\n${resetUrl}\n\nThe link expires in 30 minutes. If you did not request a reset, you can ignore this email.`,
    }).catch(() => { console.error(JSON.stringify({ event: "admin_password_reset_email_failed" })); }),
  );
}
