import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextResponse, type NextRequest } from "next/server";
import { getCatalog } from "@/lib/server/catalog";
import { getDatabase } from "@/lib/server/database";
import { allowPublicRequest, isSameOrigin } from "@/lib/server/public-request";
import { demoModelRun } from "./demo";
import { maxUploadBytes, normaliseJpeg, readLimited } from "./image";
import { enumValue, record, techniques } from "./schema";
import { studioSettings, type StudioVariables } from "./settings";
import { StudioError, studioResult, studioUnavailable } from "./service";
import { loadRugDesigns, pruneUsage, today, writeUsage, type UsageEvent } from "./storage";
import type { ModelRunner } from "./vision";

const sessionCookie = "zari_studio_session";
const verifyAction = "studio_recommend";
const identifier = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const noStore = { "Cache-Control": "private, no-store" };

function isStudioOrigin(request: NextRequest, demo: boolean) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  if (isSameOrigin(request)) return true;
  // Next dev can canonicalise a loopback URL to localhost while the browser
  // retains 127.0.0.1. Only permit the local alias in the offline demo.
  const host = request.headers.get("host");
  return demo && host !== null && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
    && request.headers.get("origin") === "http://" + host;
}
type StudioBindings = StudioVariables & { STUDIO_AI?: { run: ModelRunner } };

export async function getStudioRuntime() {
  const context = await getCloudflareContext({ async: true }).catch(() => null);
  const env: StudioBindings = context?.env ?? {};
  const dev = process.env.NODE_ENV === "development";
  const demo = dev && process.env.STUDIO_MOCK === "1";
  const config = studioSettings(demo ? { ...env, ...process.env, STUDIO_ENABLED: "1", STUDIO_CACHE_SECRET: "local-studio-mock-only" } : env);
  return { context, config, demo, ai: env.STUDIO_AI };
}

async function verifyTurnstile(request: NextRequest, secret: string) {
  const token = request.headers.get("x-studio-turnstile");
  if (!token || token.length > 2048) return false;
  const body = new URLSearchParams({ secret, response: token });
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) body.set("remoteip", ip);
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", signal: AbortSignal.timeout(3500), body,
    });
    if (!response.ok) return false;
    const result = record(await response.json());
    return result?.success === true && result.action === verifyAction && result.hostname === new URL(request.url).hostname;
  } catch { return false; }
}

async function readAnalysisId(request: NextRequest) {
  const body = await readLimited(request, 512);
  if (!body) return null;
  try {
    const id = record(JSON.parse(new TextDecoder().decode(body)))?.analysis_id;
    return typeof id === "string" && identifier.test(id) ? id : null;
  } catch { return null; }
}

export async function handleStudioRequest(request: NextRequest, operation: "recommend" | "refine") {
  const started = Date.now();
  const { context, config, ai, demo } = await getStudioRuntime();
  const session = request.cookies.get(sessionCookie)?.value;
  const visitor = session && identifier.test(session) ? session : crypto.randomUUID();
  const requestOrigin = new URL(request.url);
  const reply = (data: object, status: number, setCookie: boolean) => {
    const response = NextResponse.json(data, { status, headers: noStore });
    if (setCookie) response.cookies.set(sessionCookie, visitor, {
      httpOnly: true, secure: requestOrigin.protocol === "https:", sameSite: "strict", path: "/api/studio", maxAge: config.ttl,
    });
    return response;
  };

  if (!config.enabled) return reply({ error: "Studio is currently closed.", code: "disabled" }, 404, false);
  if (!isStudioOrigin(request, demo)) {
    return reply({ error: "Open Studio on the ZARI website.", code: "origin" }, 403, false);
  }
  if (!config.model || !config.cacheSecret || (!demo && (!ai || config.cacheSecret.length < 32 || !config.turnstileSecret || !config.siteKey))) {
    return reply({ error: studioUnavailable().message, code: "unavailable" }, 503, false);
  }
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim();
  const technique = request.headers.get("x-studio-technique");
  if (!enumValue(techniques, technique) || contentType !== (operation === "recommend" ? "image/jpeg" : "application/json")) {
    return reply({ error: "Choose a photo and a craftsmanship preference.", code: "invalid_request" }, 400, false);
  }

  const usage: UsageEvent = { day: today(), model: config.model, outcome: "error", cacheHit: false, called: false,
    input: null, output: null, neurons: 0, inferenceMs: null, responseMs: 0 };
  const database = await getDatabase().catch(() => null);
  if (!database) return reply({ error: studioUnavailable().message, code: "unavailable" }, 503, false);
  try {
    if (operation === "recommend" && !demo && !await verifyTurnstile(request, config.turnstileSecret!)) {
      throw new StudioError("verify", 403, "Please complete the security check and try again.");
    }
    if (!await allowPublicRequest(database, request, "studio-" + operation, operation === "recommend" ? 6 : 18)) {
      throw new StudioError("rate", 429, "Studio needs a moment. Please try again shortly.");
    }
    const run: ModelRunner = demo
      ? demoModelRun
      : (model, input) => ai!.run(model, input);
    const deps = { database, config, run, demo, getRugs: async () => {
      const [catalogue, designs] = await Promise.all([getCatalog(), loadRugDesigns(database)]);
      return { products: catalogue.products, designs: demo ? designs.map((design) => ({ ...design, madeToOrder: true })) : designs };
    } };
    if (operation === "recommend") {
      const raw = await readLimited(request, maxUploadBytes);
      const photo = raw ? normaliseJpeg(raw, config.resolution) : null;
      if (!photo) throw new StudioError("invalid_photo", 422, "Choose a clear room photo in JPEG, PNG or WebP format.");
      return reply(await studioResult(deps, visitor, { technique, photo }, usage), 200, true);
    }

    const analysisId = await readAnalysisId(request);
    if (!session || !analysisId) throw new StudioError("expired", 410, "This room session expired. Select your photo again to start a new one.");
    return reply(await studioResult(deps, visitor, { technique, analysisId }, usage), 200, false);
  } catch (error) {
    const failure = error instanceof StudioError ? error : studioUnavailable();
    usage.outcome = failure.code;
    return reply({ error: failure.message, code: failure.code }, failure.status, operation === "recommend");
  } finally {
    // Failed challenges do not create an unbounded telemetry write surface.
    if (usage.outcome !== "verify" && usage.outcome !== "rate") {
      usage.responseMs = Date.now() - started;
      const maintenance = writeUsage(database, usage).then(async () => {
        if (crypto.getRandomValues(new Uint8Array(1))[0] === 0) await pruneUsage(database);
      }).catch(() => console.warn(JSON.stringify({ feature: "zari-studio", event: "telemetry_write_failed" })));
      if (context?.ctx) context.ctx.waitUntil(maintenance);
      else await maintenance;
    }
  }
}
