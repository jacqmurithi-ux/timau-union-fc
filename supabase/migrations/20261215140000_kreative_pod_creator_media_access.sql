begin;
drop policy if exists marketplace_creator_images_upload on storage.objects;
create policy marketplace_creator_images_upload on storage.objects for insert to authenticated
with check(bucket_id='shop-product-images' and exists(
 select 1 from public.marketplace_creators c
 where c.user_id=auth.uid() and c.status='approved'
 and split_part(name,'/',1)=c.id::text
));
drop policy if exists marketplace_creator_images_update on storage.objects;
create policy marketplace_creator_images_update on storage.objects for update to authenticated
using(bucket_id='shop-product-images' and exists(select 1 from public.marketplace_creators c where c.user_id=auth.uid() and c.status='approved' and split_part(name,'/',1)=c.id::text))
with check(bucket_id='shop-product-images' and exists(select 1 from public.marketplace_creators c where c.user_id=auth.uid() and c.status='approved' and split_part(name,'/',1)=c.id::text));
drop policy if exists marketplace_creator_images_delete on storage.objects;
create policy marketplace_creator_images_delete on storage.objects for delete to authenticated
using(bucket_id='shop-product-images' and exists(select 1 from public.marketplace_creators c where c.user_id=auth.uid() and c.status='approved' and split_part(name,'/',1)=c.id::text));
notify pgrst,'reload schema';
commit;
