import "server-only";

import { sign } from "node:crypto";
import { getCloudflareContext } from "@opennextjs/cloudflare";

const github = "https://api.github.com";
const workflow = "zarirugs/website/actions/workflows/instagram-publish.yml";

interface DispatchApp {
  appId: string;
  installationId: string;
  privateKey: string;
}

export async function getInstagramDispatchApp(): Promise<DispatchApp | null> {
  const { env } = await getCloudflareContext({ async: true });
  const setting = (env as { GITHUB_INSTAGRAM_DISPATCH_APP?: string }).GITHUB_INSTAGRAM_DISPATCH_APP;
  if (!setting) return null;
  try {
    const { appId, installationId, privateKey } = JSON.parse(setting);
    if (typeof appId !== "string" || !/^\d+$/.test(appId) ||
        typeof installationId !== "string" || !/^\d+$/.test(installationId) ||
        typeof privateKey !== "string" || !/^-----BEGIN (RSA )?PRIVATE KEY-----/.test(privateKey)) return null;
    return { appId, installationId, privateKey };
  } catch {
    return null;
  }
}

function appJwt(app: DispatchApp) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss: app.appId, iat: now - 60, exp: now + 480 })).toString("base64url");
  const data = `${header}.${payload}`;
  return `${data}.${sign("RSA-SHA256", Buffer.from(data), app.privateKey).toString("base64url")}`;
}

function githubPost(path: string, token: string, body: object) {
  return fetch(`${github}/${path}`, {
    method: "POST",
    redirect: "error",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "ZARI-Operations",
      "x-github-api-version": "2026-03-10",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
}

export async function dispatchInstagram(app: DispatchApp, postId: string | null) {
  const access = await githubPost(`app/installations/${app.installationId}/access_tokens`, appJwt(app), {
    repositories: ["website"],
    permissions: { actions: "write" },
  });
  if (!access.ok) throw new Error("GitHub refused the publisher app credentials.");
  const { token } = await access.json() as { token?: unknown };
  if (typeof token !== "string" || !token) throw new Error("GitHub did not return an installation token.");

  const dispatch = await githubPost(`repos/${workflow}/dispatches`, token, {
    ref: "main",
    inputs: postId === null ? { connection_only: true } : { connection_only: false, post_id: postId },
  });
  if (!dispatch.ok) throw new Error("GitHub did not accept the Instagram workflow request.");
  if (dispatch.status === 204) return null;
  const run = await dispatch.json().catch(() => null) as { workflow_run_id?: unknown } | null;
  return typeof run?.workflow_run_id === "number" ? run.workflow_run_id : null;
}
