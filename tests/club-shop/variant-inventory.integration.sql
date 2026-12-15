\\set ON_ERROR_STOP on
-- Variant inventory is allocated explicitly; aggregate stock is never auto-converted.
insert into public.shop_products(id,name,description,price_kes,stock_quantity,active,size_options,color_options)
values('20000000-0000-4000-8000-000000000007','Allocated variant CI shirt','CI fixture only',100,9,true,
       array['Small','Medium'],array['Red','Black'])
on conflict(id) do nothing;

insert into public.shop_product_variants(id,product_id,size,color,stock_quantity)
values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000007','Small','Red',2),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000007','Medium','Black',3)
on conflict(id) do nothing;

do $$
begin
 if (select stock_quantity from public.shop_products where id='20000000-0000-4000-8000-000000000007')<>9 then
   raise exception 'Aggregate stock was modified during variant allocation';
 end if;
 if (select count(*) from public.shop_product_variants where product_id='20000000-0000-4000-8000-000000000007')<>2 then
   raise exception 'Variant rows were not created';
 end if;
end $$;

set role service_role;
select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000007","variant_id":"30000000-0000-4000-8000-000000000001","quantity":2,"size":"Small","color":"Red"}]'::jsonb,
 'Variant CI Customer','variant-new-ci@example.org','0712345678','pickup',''
)->>'order_id') as variant_order_id \\gset

do $$
begin
 begin
  perform public.shop_create_order(
   '[{"product_id":"20000000-0000-4000-8000-000000000007","quantity":1,"size":"Small","color":"Red"}]'::jsonb,
   'Missing Variant Customer','missing-variant@example.org','0712345678','pickup','');
  raise exception 'Checkout without variant id unexpectedly succeeded';
 exception when others then
  if sqlerrm='Checkout without variant id unexpectedly succeeded' then raise; end if;
  if sqlerrm not like 'This product requires an allocated%' then raise; end if;
 end;
end $$;

insert into public.shop_payments(order_id,reference,amount_kes)
values(:'variant_order_id','variant-new-ci-payment',200);
select public.shop_finalize_payment('variant-new-ci-payment',20000,'KES','{"ci":true}'::jsonb);
do $$
begin
 if (select stock_quantity from public.shop_product_variants where id='30000000-0000-4000-8000-000000000001')<>0 then
   raise exception 'Verified payment did not deduct exact variant stock';
 end if;
 if (select stock_quantity from public.shop_products where id='20000000-0000-4000-8000-000000000007')<>9 then
   raise exception 'Variant payment incorrectly deducted aggregate product stock';
 end if;
 if not exists(select 1 from public.shop_variant_stock_movements
   where variant_id='30000000-0000-4000-8000-000000000001' and movement_type='sale'
   and quantity_change=-2 and quantity_before=2 and quantity_after=0) then
   raise exception 'Variant sale movement audit missing';
 end if;
end $$;
reset role;
