# Zari Studio

Studio adds a room styling experience at `/studio` and a discovery link in the shop when `STUDIO_ENABLED=1`. It uses the existing Next.js/OpenNext Worker, ZARI product pages, D1 and media. No new Cloudflare service other than the Workers AI binding and the free Turnstile widget is required.

## Local development

Use Node 24. Apply migrations and the December catalogue release to local D1, then start the mock.

```sh
npm ci
npx wrangler d1 migrations apply zari-orders --local
npx wrangler d1 execute zari-orders --local --file=db/catalogue-releases/0001_publish_december_rugs.sql
STUDIO_MOCK=1 npm run dev -- --hostname 127.0.0.1 --port 3217
```

With the server running, generate design data from the locally seeded catalogue and import it into the same local D1 database.

```sh
node scripts/studio/enrich.mjs --catalogue http://127.0.0.1:3217/api/catalog
npx wrangler d1 execute zari-orders --local --file=.studio-work/catalogue-designs.sql
```

Open `http://127.0.0.1:3217/studio`. The mock uses one sample visual profile for all valid uploads and simulates made-to-order eligibility. It uses real product records and displays a demo label. The production Worker cannot run this mode.

Run the test suites and Cloudflare build with the usual repository commands.

```sh
npm run lint
npm run typecheck
npm run test:store
npm run build:cloudflare
npx wrangler deploy --dry-run
```

The optional browser smoke test requires a locally installed Chrome or Chromium and Playwright Core in any temporary folder. It checks upload, results and refinement at 1440, 390 and 320 px, plus product navigation and invalid or cross-session requests.

```sh
npm install --prefix /tmp/zari-studio-browser playwright-core --no-audit --no-fund
STUDIO_PLAYWRIGHT_MODULE=/tmp/zari-studio-browser/node_modules/playwright-core/index.mjs \
STUDIO_CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
node scripts/studio/browser-smoke.mjs
```

## Catalogue design metadata

`scripts/studio/catalogue-review.json` pins the hand-reviewed palette, visual weight, pattern, texture and style tags for 15 ZARI products to the hashes of their catalogue photographs. These are styling attributes. Construction, price, inventory, size, materials, room merchandising tags, product links and photographs come from the current storefront catalogue.

```sh
node scripts/studio/enrich.mjs --limit 15
```

The command reads the catalogue and a small decoded sample of each product photo. For new unreviewed rugs it combines catalogue design tags with an RGB-to-LAB palette, brightness and contrast. It atomically checkpoints completed products by photo content, catalogue tags, review data and schema version, then emits idempotent SQL. The command makes zero AI calls. Keep the ignored state file between runs to resume work. Re-run after adding a product, revising catalogue styling tags, or replacing images. Use new media URLs for replacement photos so Studio immediately excludes stale design records.

A merchandiser can add or correct a review entry after checking the actual photo. Record the photo SHA-256 and a valid design object. The generated SQL honours `manual_lock=1`, so a change to an already locked row requires a deliberate, targeted merchant update. For a reviewed transition, inspect the output for the exact SKU and hash, clear that SKU’s lock and import its replacement in the same D1 transaction or SQL migration. The generated status of the replacement restores the lock when the source is manually reviewed.

Stock comes directly from the available offer or variant. Use `studio_made_to_order` only when the atelier has confirmed it can fulfil that SKU. Record the approving operator and remove the row when that status changes. A published enquiry listing alone is insufficient. The December catalogue snapshot contained 15 unpriced, zero-stock rugs and two legacy enquiry listings had already been unpublished. Studio carries `price: null` through as “Price on request” when a rug is legitimately made to order and has no published price.

## Cloudflare setup

1. Verify the account is on Workers Free and review shared Workers AI use in its dashboard. Keep the committed feature flag at `0` during deployment preparation. Cloudflare Free provides 10,000 shared neurons per UTC day, with provider enforcement above quota. [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
2. Apply D1 migration `0023_zari_studio.sql` through the repository's migration workflow. Generate and inspect the design SQL against the current approved catalogue. Apply it to the existing D1 with `npx wrangler d1 execute zari-orders --remote --file=.studio-work/catalogue-designs.sql`. Verify eligible products and enough range before opening Studio.
3. Create a managed free Turnstile widget in the owning Cloudflare account for the storefront hostname. Use a separate widget or allowlist for a staging hostname. Set the public `STUDIO_TURNSTILE_SITE_KEY` under `vars` in `wrangler.jsonc`. Put `STUDIO_TURNSTILE_SECRET` and a random, private value of at least 32 characters in Workers secrets. [Cloudflare Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
4. Run the live benchmark and independent recommendation review described in [BENCHMARK.md](BENCHMARK.md). For an end-to-end test on a staging Worker, use a staging D1 and Turnstile widget, submit a licensed photo, refine it and verify the single call in usage. Test quota fallback by setting the staging `STUDIO_DAILY_NEURONS` to `0`. Keep secrets in the Worker.
5. Once approved for release, set `STUDIO_ENABLED=1` in the target Worker configuration and run the repository’s deployment flow. The existing workflow deploys pushes to `main`. For a manual release use `npm run build:cloudflare` and `npm run deploy:cloudflare`. To close Studio again, set the flag to `0` and redeploy.

```sh
npx wrangler secret put STUDIO_TURNSTILE_SECRET
npx wrangler secret put STUDIO_CACHE_SECRET
```

### Model and operational settings

[.dev.vars.studio.example](../../.dev.vars.studio.example) lists supported keys. In production, use Wrangler variables and secrets. Change `STUDIO_MODEL` to a validated adapter ID and redeploy. Document the model's terms, run a fresh benchmark and set an appropriate `STUDIO_RESERVE_NEURONS`. Changing the model, its revision, the prompt, resolution or analysis schema changes the cache namespace. Changing score weights and updating products preserve cached analysis.

`STUDIO_WEIGHTS` accepts JSON with `colour`, `style`, `pattern`, `texture`, `room` and `contrast`. The weights are normalised, with defaults of 30, 25, 15, 10, 10 and 10. `STUDIO_MIN_SCORE` and `STUDIO_DIVERSITY` control the score floor and variety. The default 768 px edge size, 8.5 second inference deadline and one hour cache are provisional. The API uses the existing public request limiter and validates the Turnstile token, exact hostname and `studio_recommend` action for new analyses.

Use the existing admin bearer token with `GET /api/studio/usage` to inspect UTC-day counts, model calls, reported tokens, cache hits, estimated remaining budget, inference failures, and P50/P95 inference and route latencies. The recorder captures coarse counts and elapsed time. It excludes room or photo content. The internal budget reserves estimated neurons atomically in D1 before each new model call, then adjusts with reported token counts where available. Failed/timeout calls retain the reserve. An inference deadline stops the customer wait, and a short D1 lease limits duplicate in-flight work. Cloudflare may still finish the remote call.

No scoped account usage collector is configured. Use the Workers AI dashboard for authoritative totals across the account. Studio caps its own reservations at 8,000 per UTC day and relies on Workers Free to enforce the account allowance. The benchmark CLI uses a separate local allowance and also draws from the account allocation when run live.

## Photo handling

The client checks the source image header, dimensions and size, then decodes it in the browser, applies EXIF orientation and exports a bounded, aspect-preserving JPEG with new metadata. The Worker streams at most 700 KB, checks the JPEG structure and dimensions, strips application/comment segments again and passes the result to the provider decoder. It hashes the normalised bytes and keys the cache with a server secret, the browser session and the preprocessing/model versions. A separate random analysis ID and an HttpOnly first-party cookie scope refinements to the originating browser. API responses are private and uncached.

Only allowlisted room attributes are stored. Profiles expire after the configured cache lifetime, one hour by default. Expired rows are removed as new Studio requests are recorded. The photos pass through memory and Workers AI, with no photo payload in application logs or durable storage. The app preview is a local object URL. The selected adapters are listed as zero data retention by Cloudflare. [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)

## File map

| Files | Purpose |
| --- | --- |
| `app/studio/page.tsx`, `Studio.tsx`, `studio.module.css` | Studio route and responsive interface |
| `app/api/studio/recommend/route.ts`, `refine/route.ts`, `usage/route.ts` | Analysis, technique refinement and operator metrics |
| `lib/studio/schema.ts`, `vision.ts`, `clef.ts`, `image.ts` | Normalisation, prompts, schemas and model adapters |
| `lib/studio/ranking.ts`, `colour.ts` | Eligibility, scoring, diversity, and personalised explanations |
| `lib/studio/storage.ts`, `service.ts`, `server.ts`, `settings.ts`, `demo.ts` | Session cache, telemetry, quota, abuse controls and local mock |
| `db/migrations/0023_zari_studio.sql` | Additive Studio tables in the existing database |
| `scripts/studio/enrich.mjs`, `catalogue-review.json` | Resumable catalogue enrichment and reviewed data |
| `scripts/studio/benchmark.mjs`, `rooms.json`, `docs/studio/BENCHMARK.md` | Licensed benchmark manifest, runner and results |
| `tests/studio.test.ts`, `scripts/studio/browser-smoke.mjs` | Unit, SQLite integration and browser checks |
| `app/shop/ShopPageView.tsx`, `app/shop/page.module.css`, `app/privacy/page.tsx` | Storefront entry and photo privacy disclosure |
| `wrangler.jsonc`, `.dev.vars.studio.example`, `next.config.ts`, `types/cloudflare.d.ts`, `tsconfig.json`, `.gitignore`, `README.md` | Worker binding, settings, local tooling and documentation |

Plain local development keeps Worker bindings local. For a credentialled session that intentionally calls remote Workers AI from the development server, use `STUDIO_REMOTE_AI=1` with the necessary Cloudflare credentials and local Turnstile configuration.
