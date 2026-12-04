# ZARI shop review and release

The storefront uses Next.js, Cloudflare D1 and the existing ZARI media and order desk. The homepage collection cards now link to Hand Knotted, Hand Tufted and Bespoke. The current ZARI catalogue remains the production data source. Product URLs stay at `/rugs/[sku]`, and historic collection routes and `/shop?category=…` links remain valid.

## Review the candidate assortment locally

Run from the repository root with Node 24 and the project dependencies installed.

```sh
node scripts/shop/prepare-review.mjs ../zari-shop-review
ZARI_SHOP_PREVIEW_FILE="$(cd ../zari-shop-review && pwd)/catalogue-preview.json" npm run dev
```

The first command reads the 55 candidate records and the selected photograph references, caches the originals without changing them, generates responsive WebP derivatives in the private review directory and writes two JSON files. `catalogue-review.json` records the product source URL, photo source URL, role, rights, dimensions, SHA-256, candidate state and category coverage. Run it again to reuse the originals. The development server reads these files from outside the public asset tree. Approved photographs will be saved separately to ZARI’s existing media library.

The preview uses the original photography of 15 candidates. Their construction and fibre labels reflect the source listings. Room and design tags in this preview are merchandising proposals. The preview flag is honoured only by the development server. These entries have no approved prices or stock and cannot be ordered from the preview.

## Review gates

- Request a read-only Shopify export from Bhadohi Rug with stable product and variant IDs, SKU, dimensions, materials, media, and variant availability. Direct product and product JSON requests returned HTTP 429 from the execution environment. Public product pages and CDN photos supplied the media used for the preview. ZARI pricing and lead times need separate approval.
- Review each candidate against manufacturing records, an original full-rug photo and adequate supporting views. Of the 55 candidates, 15 have been inspected at equal scale for this preview and zero have been approved for launch. The other 40 remain candidates. Muglai needs a verified lifestyle view for flagship use, Mohin needs a clean overhead, and Tree Motif needs a second view. Several other preview entries lack edge, backing or room photography. The structured report lists the actual roles found for each reviewed piece.
- Resolve Meshi's construction, the Ombre Sage Green and Chocolate design family, and the conditional silk compositions. Silk navigation and indexing require at least ten published designs with a verified genuine silk label. Size, shape, colour, space and stock should be checked against the actual variants.

## Populate ZARI

After approval, save each design's original master and approved derivatives in the existing media library, and attach the front, detail, edge, backing and lifestyle photographs to the design in viewing order. Maintain a source ID–to–ZARI SKU mapping with the review files. Reconcile by that mapping for future updates and preserve approved ZARI copy and pricing. The review command does not write to D1, R2 or the source store.

Use the existing approved ZARI product and inventory records for titles, descriptions, prices, stock and media. Use `product_attributes` for verified construction, fibre, sizes and colours. Migration `0018_shop_merchandising.sql` adds design, space and shape tags, search synonyms, category-specific featured ranks and explicit silk verification. Store tag values as JSON arrays of category slugs and featured ranks as a JSON object keyed by category slug or `all`. Only assign space tags after checking suitable sizes and use. For design families with separate sellable sizes, `shop_product_variants` maps each existing orderable SKU to its parent design and optional media. The public gallery uses only the parent and the order desk continues to validate the variant SKU against inventory.

Validate on a staging D1/R2 environment with the approved records before approving a release. Run `npm run lint`, `npm run typecheck`, `npm run test:store` and `npm run build:cloudflare`. Apply migration 0018 through the usual D1 migration step. The repository workflow deploys pushes to `main`, so keep this branch separate until the catalogue and site release have been approved. The development-only preview photographs are for review.

## Publish a catalogue release

The first approved release is tracked in `db/catalogue-releases/0001_publish_december_rugs.sql`. It adds 15 enquiry-only listings and 46 original photographs. The standard production workflow deploys the static images, verifies their public URLs, then applies the catalogue release through D1. The release history is tracked separately from schema migrations so later deploys preserve edits made in the admin portal.
