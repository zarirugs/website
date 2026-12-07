import "server-only";

import { base64ToBytes, stringToBytes } from "@/lib/server/crypto";
import { instagramServiceAccount } from "@/lib/server/instagram-service-account";

type Scope = "queue:read" | "media:upload" | "queue:schedule" | "queue:facebook:read" | "queue:facebook:schedule";
const audience = "https://admin.zarirugs.com/api/instagram";
const maxLifetime = 300;

function decode(value: string) {
  return base64ToBytes(value.replaceAll("-", "+").replaceAll("_", "/"));
}

/** Verify a short-lived token for one specific Instagram action. */
export async function instagramServiceActor(request: Request, scope: Scope) {
  const authorization = request.headers.get("authorization");
  if (!authorization || authorization.length > 2048) return null;
  const match = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(authorization);
  if (!match) return null;
  const [, header, payload, signature] = match;

  try {
    const decoder = new TextDecoder();
    const metadata = JSON.parse(decoder.decode(decode(header)));
    const claims = JSON.parse(decoder.decode(decode(payload)));
    const now = Math.floor(Date.now() / 1000);
    if (metadata?.alg !== "EdDSA" || metadata.typ !== "JWT" ||
        claims?.iss !== instagramServiceAccount.id || claims.aud !== audience ||
        claims.scope !== scope || !Number.isSafeInteger(claims.iat) ||
        !Number.isSafeInteger(claims.exp) || claims.iat > now + 30 || claims.exp <= now ||
        claims.exp <= claims.iat || claims.exp - claims.iat > maxLifetime) return null;

    const key = await crypto.subtle.importKey("raw", decode(instagramServiceAccount.publicKey), "Ed25519", false, ["verify"]);
    const valid = await crypto.subtle.verify("Ed25519", key, decode(signature), stringToBytes(`${header}.${payload}`));
    return valid ? `service:${instagramServiceAccount.id}` : null;
  } catch {
    return null;
  }
}
