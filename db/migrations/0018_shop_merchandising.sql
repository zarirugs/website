-- Store approved storefront attributes separately from the legacy collection and stock records.
CREATE TABLE IF NOT EXISTS shop_product_details (
  sku TEXT PRIMARY KEY REFERENCES product_catalog(sku) ON DELETE CASCADE,
  designs TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(designs)),
  spaces TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(spaces)),
  shapes TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(shapes)),
  synonyms TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(synonyms)),
  featured_ranks TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(featured_ranks)),
  silk_verified INTEGER NOT NULL DEFAULT 0 CHECK (silk_verified IN (0, 1))
);

-- Each orderable size still uses the existing inventory SKU and stock enforcement.
CREATE TABLE IF NOT EXISTS shop_product_variants (
  sku TEXT PRIMARY KEY REFERENCES product_catalog(sku) ON DELETE CASCADE,
  parent_sku TEXT NOT NULL REFERENCES product_catalog(sku) ON DELETE CASCADE,
  size_label TEXT NOT NULL CHECK (length(trim(size_label)) > 0),
  media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  CHECK (sku <> parent_sku)
);
CREATE INDEX IF NOT EXISTS shop_product_variants_by_parent ON shop_product_variants (parent_sku, sort_order);
