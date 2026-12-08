begin;
-- Remove artwork/design uploads from every shop product.
-- Production was checked before this migration: no product artwork references or stored objects exist.
alter table public.shop_products drop column if exists product_artwork;
-- Remove the now-unused private artwork bucket. Product photos use a separate bucket and remain intact.
delete from storage.buckets where id = 'shop-product-artwork';
commit;
