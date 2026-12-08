begin;
-- Artwork/design uploads are no longer part of the club shop product workflow.
-- The live catalogue was checked and contains no product artwork references.
alter table public.shop_products drop column if exists product_artwork;
commit;
