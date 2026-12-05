-- Retire the original collection covers in place so existing category and
-- enquiry references resolve to responsive photographs already in the shop.
UPDATE media_assets
SET source_type = 'url',
    image_url = '/images/shop/rugs/zr-009-lifestyle-s1-810.webp',
    alt_text = 'Olive Green rug in a living room',
    object_key = NULL,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 'media-default-heritage'
  AND (object_key = 'site/defaults/collection-1.jpg' OR image_url = '/images/collection-1.jpg');

UPDATE media_assets
SET source_type = 'url',
    image_url = '/images/shop/rugs/zr-014-lifestyle-s1-1109.webp',
    alt_text = 'Hood rug next to upholstered furniture',
    object_key = NULL,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 'media-default-contemporary'
  AND (object_key = 'site/defaults/collection-2.png' OR image_url = '/images/collection-2.png');

UPDATE media_assets
SET source_type = 'url',
    image_url = '/images/shop/rugs/zr-042-lifestyle-s1-921.webp',
    alt_text = 'Coca rug in a living room',
    object_key = NULL,
    updated_at = CURRENT_TIMESTAMP
WHERE id = 'media-default-bespoke'
  AND (object_key = 'site/defaults/collection-3.jpg' OR image_url = '/images/collection-3.jpg');

-- The live Heritage cover was switched to a separate upload of the rolled rug.
UPDATE categories
SET media_asset_id = 'media-default-heritage'
WHERE slug = 'heritage'
  AND media_asset_id = 'f550a07b-04b9-4c8b-b117-477a4e157f6e';

UPDATE categories
SET image_url = CASE image_url
  WHEN '/images/collection-1.jpg' THEN '/images/shop/rugs/zr-009-lifestyle-s1-810.webp'
  WHEN '/images/collection-2.png' THEN '/images/shop/rugs/zr-014-lifestyle-s1-1109.webp'
  WHEN '/images/collection-3.jpg' THEN '/images/shop/rugs/zr-042-lifestyle-s1-921.webp'
END
WHERE image_url IN ('/images/collection-1.jpg', '/images/collection-2.png', '/images/collection-3.jpg');
