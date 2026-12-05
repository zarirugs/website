-- These two legacy records describe collections rather than individual rugs.
UPDATE product_catalog
SET is_visible = 0,
    updated_at = CURRENT_TIMESTAMP
WHERE sku IN ('ZAR-HER-001', 'ZAR-CON-001')
  AND is_visible = 1;
