\set ON_ERROR_STOP on
-- Variant selections are captured on each line while inventory remains shared per product.
insert into public.shop_products(id,name,description,price_kes,stock_quantity,active,size_options,color_options)
values('20000000-0000-4000-8000-000000000006','Variant integration shirt','CI fixture only',100,4,true,
       array['Small','Medium','Large','2XL','3XL'],array['Red','Black'])
on conflict(id) do nothing;

do $$
begin
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_products' and column_name='size_options') then raise exception 'Product size options column missing'; end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_products' and column_name='color_options') then raise exception 'Product colour options column missing'; end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_order_items' and column_name='selected_size') then raise exception 'Order selected size column missing'; end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_order_items' and column_name='selected_color') then raise exception 'Order selected colour column missing'; end if;
 if has_column_privilege('authenticated','public.shop_products','size_options','UPDATE') is not true then raise exception 'Manager size options update grant missing'; end if;
end $$;

set role service_role;
select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000006","quantity":2,"size":"Small","color":"Red"},{"product_id":"20000000-0000-4000-8000-000000000006","quantity":2,"size":"3XL","color":"Black"}]'::jsonb,
 'Variant CI Customer','variant-ci@example.org','0712345678','pickup',''
)->>'order_id') as variant_order_id \gset

do $variant_validation$
begin
 begin
  perform public.shop_create_order(
   '[{"product_id":"20000000-0000-4000-8000-000000000006","quantity":1,"size":"XS","color":"Red"}]'::jsonb,
   'Invalid Size Customer','invalid-size@example.org','0712345678','pickup','');
  raise exception 'Unsupported XS size unexpectedly accepted';
 exception when others then
  if sqlerrm='Unsupported XS size unexpectedly accepted' then raise; end if;
  if sqlerrm not like 'Choose an available size%' then raise; end if;
 end;
 begin
  perform public.shop_create_order(
   '[{"product_id":"20000000-0000-4000-8000-000000000006","quantity":1,"size":"Small","color":"Blue"}]'::jsonb,
   'Invalid Colour Customer','invalid-colour@example.org','0712345678','pickup','');
  raise exception 'Unsupported colour unexpectedly accepted';
 exception when others then
  if sqlerrm='Unsupported colour unexpectedly accepted' then raise; end if;
  if sqlerrm not like 'Choose an available colour%' then raise; end if;
 end;
 begin
  perform public.shop_create_order(
   '[{"product_id":"20000000-0000-4000-8000-000000000006","quantity":1,"size":"Medium","color":"Red"},{"product_id":"20000000-0000-4000-8000-000000000006","quantity":1,"size":"Large","color":"Black"}]'::jsonb,
   'Aggregate Oversell Customer','aggregate-oversell@example.org','0712345678','pickup','');
  raise exception 'Aggregate variant reservation unexpectedly oversold shared stock';
 exception when others then
  if sqlerrm='Aggregate variant reservation unexpectedly oversold shared stock' then raise; end if;
  if sqlerrm<>'A selected item is unavailable or has insufficient stock' then raise; end if;
 end;
end $variant_validation$;

insert into public.shop_payments(order_id,reference,amount_kes)
values(:'variant_order_id','variant-ci-payment',400);

select public.shop_finalize_payment('variant-ci-payment',40000,'KES','{"domain":"live","ci":true}'::jsonb);
do $variant_finalized$
declare v_count integer; v_size_count integer;
begin
 if (select stock_quantity from public.shop_products where id='20000000-0000-4000-8000-000000000006')<>0 then raise exception 'Shared stock was not deducted by aggregate quantity'; end if;
 select count(*) into v_count from public.shop_stock_movements
 where product_id='20000000-0000-4000-8000-000000000006' and movement_type='sale' and quantity_change=-4 and quantity_before=4 and quantity_after=0;
 if v_count<>1 then raise exception 'Variant sale must create one aggregate stock movement of -4'; end if;
 select count(*) into v_size_count from public.shop_order_items
 where order_id=(select id from public.shop_orders where customer_email='variant-ci@example.org') and selected_size in ('Small','3XL') and selected_color in ('Red','Black');
 if v_size_count<>2 then raise exception 'Selected sizes and colours were not saved on both order lines'; end if;
end $variant_finalized$;
reset role;

do $size_constraint$
begin
 begin
  update public.shop_products set size_options=array['XS'] where id='20000000-0000-4000-8000-000000000006';
  raise exception 'Unsupported product size option unexpectedly stored';
 exception when check_violation then null;
 end;
end $size_constraint$;
