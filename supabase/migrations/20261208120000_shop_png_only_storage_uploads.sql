begin;

-- Enforce PNG-only uploads at the Storage service boundary for every shop product asset.
-- Existing stored objects and product/order records are not modified.
update storage.buckets
set allowed_mime_types = array['image/png']::text[]
where id in ('shop-product-images','shop-product-artwork');

-- Keep the existing per-bucket limits: 8 MB for public product photos and
-- 20 MB for private production artwork.

commit;
