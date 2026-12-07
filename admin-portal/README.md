# ZARI Operations Portal

This is a standalone Next.js/OpenNext Cloudflare Worker for `admin.zarirugs.com`.
It has its own admin-only session cookie and shares the `zari-orders` D1 database with the customer storefront.

## Storefront media library

The dashboard includes a **Storefront media** library. Each item has a name and optional description, and can be created from an uploaded image or MP4 video, an external media link, or a hex colour. Videos can be assigned to the Homepage hero; images and colours remain available for the other placements. The original hero image stays in the library so the homepage can be switched back at any time.

Uploaded files are stored in the shared Cloudflare R2 bucket. Create it once before the first deploy:

```sh
npx wrangler r2 bucket create zari-media --location apac
```

Both the storefront and this portal declare the same `ZARI_MEDIA` bucket binding. The deployment workflow applies `0005_site_media_library.sql` automatically.

## Social publishing

The Social publishing workspace stores the schedule in D1 and runs publishing in the private `zari-instagram-publisher` Worker. Its one-minute cron checks for due approval records and resumes Meta media containers before retrying a publication. Use **Edit schedule** to update the title, caption, media, category, or publishing time. **Cancel schedule** removes the post from the publishing queue and frees its weekly slot. The post stays in the **Cancelled** filter and publishing activity. Once a publish request has reached Instagram, use the publishing activity to check its progress.

The portal allows multiple posts on the same day. Each Monday–Sunday week in IST has four Instagram posts and up to two Instagram trend posts. Education can use any remaining weekly capacity. The Worker checks the live feed against the total cap.

### Facebook Page connection

The Facebook option becomes available after the publisher verifies the configured Page. Use a Page access token with `pages_show_list`, `pages_read_engagement`, and `pages_manage_posts` from a Meta app authorized for that Page. Store the Page's Graph ID and long-lived Page access token as `FACEBOOK_PAGE_ID` and `FACEBOOK_PAGE_ACCESS_TOKEN` on `zari-instagram-publisher` in Cloudflare. The Worker checks new credentials automatically. The portal's **Check Facebook connection** button requests another check.

Select **Instagram**, **Facebook**, or **Instagram and Facebook** when scheduling. The shared media uploads once. Each destination keeps its own time, status, edit, cancel and retry controls. For Facebook Reels, select the AI disclosure when the video was created or edited with AI. A Facebook photo with an uncertain publishing response needs a Page feed check before scheduling another copy.

### Publishing service account

The `codex-instagram` service account can read both queues, upload media, and schedule new posts. It uses short-lived, action-scoped signatures. Admin sign-in is required to edit or cancel schedules and retry publication.

```sh
node scripts/instagram-service.mjs list "Post title"
node scripts/instagram-service.mjs list-facebook "Post title"
node scripts/instagram-service.mjs upload /path/to/reel.mp4 "Post title"
node scripts/instagram-service.mjs schedule /path/to/request.json
```

The schedule JSON takes `title`, `caption`, `mediaUrl` (from the upload), `publishAt` (IST as `YYYY-MM-DDTHH:mm`), `mediaType` (`REELS` or `IMAGE`), and `category` (`education` or `trend`). Set `destination` to `facebook` or `both` to include Facebook and `isAiGenerated` to `true` when applicable. Instagram is the default. Scheduling the same request through the CLI returns the original destination post IDs.

The CLI reads the private key from `~/.config/zarirugs/instagram-codex.pem` with mode 0600. Set `ZARI_INSTAGRAM_KEY` to use another private key path. Replace the registered public key in `lib/server/instagram-service-account.ts` and redeploy to rotate the credential.

The first deployment imports GitHub's historical queue and publication receipts with the Cloudflare publisher disabled. When the GitHub publishing workflow has been retired and the Cloudflare Worker has checked the Instagram account, the admin deployment enables the Cloudflare schedule. Deployments keep the publisher's existing secrets. The Worker renews the Instagram token before expiry and stores the replacement encrypted in D1.

If Meta revokes the token, replace the **INSTAGRAM_ACCESS_TOKEN** secret on `zari-instagram-publisher` in Cloudflare. The Worker detects the change and checks the replacement automatically.

## Local preview

From this directory:

```sh
npm run dev -- --port 3001
```

For first-time local setup, `.dev.vars` supplies a local-only bootstrap value. It is ignored by Git.

## Production release

Run these commands from `admin-portal/`. They deliberately target the portal Worker and the existing production D1 database.

```sh
npx wrangler d1 migrations apply zari-orders --remote --config wrangler.jsonc
npx wrangler secret put ADMIN_BOOTSTRAP_TOKEN --config wrangler.jsonc
npm run deploy:cloudflare
```

Choose a long, random bootstrap token in the interactive secret prompt. Do not commit or share it. After deployment, visit `https://admin.zarirugs.com/bootstrap` once to create the owner account with that token. The portal stores only a password hash and an HttpOnly admin-session cookie.

Once the owner account has been created, remove the bootstrap secret:

```sh
npx wrangler secret delete ADMIN_BOOTSTRAP_TOKEN --config wrangler.jsonc
```

`wrangler.jsonc` declares `admin.zarirugs.com` as a Cloudflare Custom Domain. The `zarirugs.com` zone must be active in the same Cloudflare account, and the hostname must not already have a CNAME record.

### Admin password recovery

**Forgot password?** sends a single-use reset link that expires after 30 minutes. From the workspace, **Change password** uses the current password. Both flows end existing sessions and invalidate outstanding reset links.

Production recovery uses the `ADMIN_PASSWORD_EMAIL` binding to send from `no-reply@zarirugs.com`. On Workers Free, verify each admin sign-in address under Cloudflare Email Routing → Destination Addresses. Verified addresses can receive mail from the binding when Email Routing is configured. [Cloudflare destination addresses](https://developers.cloudflare.com/email-service/configuration/destination-addresses/)

## Interface and quality checks

The portal reuses `../styles/tokens.css` and locally bundled Inter, Cormorant Garamond and Prata fonts to match the storefront. Shared workspace controls and feedback live in `components/workspace.module.css`, `AdminShell.tsx` and `Feedback.tsx`; authentication shares `AuthFrame.tsx`.

The dashboard supports `/dashboard` and `?view=categories`, `?view=media`, `?view=orders`. Category/product editing remains under `/dashboard/categories/[id]`.

Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:cloudflare` from this directory. Tests use in-memory SQLite and mocked storage, with no production credentials. Node.js 24 is used by CI.

See [the quality review](docs/portal-quality-review.md) for findings, validation and desktop/mobile screenshots.
