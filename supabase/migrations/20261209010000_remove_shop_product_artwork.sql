begin;
-- Remove artwork/design uploads from every shop product.
-- Production was checked before this migration: no product artwork references or stored objects exist.
alter table public.shop_products drop column if exists product_artwork;
commit;
