import type { D1Database } from "@/lib/server/d1";

import type { StudioVariables } from "@/lib/studio/settings";
import type { ModelRunner } from "@/lib/studio/vision";

declare global {
  interface CloudflareEnv extends StudioVariables {
    STUDIO_AI?: { run: ModelRunner };
    /** The operational database configured in wrangler.jsonc. */
    ZARI_DB?: D1Database;
    /** Set with `wrangler secret put ADMIN_TOKEN`; never expose this to the client. */
    ADMIN_TOKEN?: string;
  }
}

export {};
