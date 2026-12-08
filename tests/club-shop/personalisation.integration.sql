\set ON_ERROR_STOP on
-- Personalisation is configured per product; its fee is captured per unit on each order line.
insert into public.shop_products(id,name,description,price_kes,stock_quantity,active,size_options,customization_enabled,customization_fee_kes)
values
 ('20000000-0000-4000-8000-000000000007','Personalised kit CI fixture','CI fixture only',200,5,true,array['Small','Medium','Large','2XL','3XL'],true,75),
 ('20000000-0000-4000-8000-000000000008','Standard kit CI fixture','CI fixture only',200,5,true,array['Small','Medium','Large','2XL','3XL'],false,null)
on conflict(id) do nothing;

do $$
begin
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_products' and column_name='customization_enabled') then raise exception 'Product personalisation setting missing'; end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_products' and column_name='customization_fee_kes') then raise exception 'Product personalisation fee missing'; end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_order_items' and column_name='custom_name') then raise exception 'Order custom name snapshot missing'; end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_order_items' and column_name='custom_number') then raise exception 'Order custom number snapshot missing'; end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='shop_order_items' and column_name='customization_fee_kes') then raise exception 'Order personalisation fee snapshot missing'; end if;
 if has_column_privilege('authenticated','public.shop_products','customization_enabled','UPDATE') is not true then raise exception 'Manager personalisation setting update grant missing'; end if;
end $$;

set role service_role;
select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000007","quantity":2,"size":"Medium","customize":true,"custom_name":"JACKSON","custom_number":"10"}]'::jsonb,
 'Personalisation CI Customer','personalisation-ci@example.org','0712345678','pickup',''
)->>'order_id') as custom_order_id \gset

select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000007","quantity":1,"size":"Large","customize":false}]'::jsonb,
 'No Custom CI Customer','no-custom-ci@example.org','0712345678','pickup',''
)->>'order_id') as no_custom_order_id \gset

do $personalisation_validation$
begin
 if (select amount_kes from public.shop_orders where customer_email='personalisation-ci@example.org')<>550 then raise exception 'Per-unit personalisation fee was not included in order total'; end if;
 if (select amount_kes from public.shop_orders where customer_email='no-custom-ci@example.org')<>200 then raise exception 'No Custom order incorrectly includes personalisation fee'; end if;
 begin
  perform public.shop_create_order(
   '[{"product_id":"20000000-0000-4000-8000-000000000008","quantity":1,"size":"Small","customize":true,"custom_name":"MJ"}]'::jsonb,
   'Disabled Personalisation Customer','disabled-custom@example.org','0712345678','pickup','');
  raise exception 'Personalisation unexpectedly accepted for a product where it is disabled';
 exception when others then
  if sqlerrm='Personalisation unexpectedly accepted for a product where it is disabled' then raise; end if;
  if sqlerrm not like 'Personalisation is not available%' then raise; end if;
 end;
 begin
  perform public.shop_create_order(
   '[{"product_id":"20000000-0000-4000-8000-000000000007","quantity":1,"size":"Small","customize":true,"custom_name":"TOO-LONG-NAME"}]'::jsonb,
   'Long Name Customer','long-name-ci@example.org','0712345678','pickup','');
  raise exception 'Overlength name unexpectedly accepted';
 exception when others then
  if sqlerrm='Overlength name unexpectedly accepted' then raise; end if;
  if sqlerrm not like 'Personalised name must be no more than 10 characters' then raise; end if;
 end;
 begin
  perform public.shop_create_order(
   '[{"product_id":"20000000-0000-4000-8000-000000000007","quantity":1,"size":"Small","customize":true,"custom_number":"123"}]'::jsonb,
   'Long Number Customer','long-number-ci@example.org','0712345678','pickup','');
  raise exception 'Overlength number unexpectedly accepted';
 exception when others then
  if sqlerrm='Overlength number unexpectedly accepted' then raise; end if;
  if sqlerrm not like 'Personalised number must contain one or two digits' then raise; end if;
 end;
end $personalisation_validation$;

do $snapshot$
declare v_id uuid;
begin
 select id into v_id from public.shop_orders where customer_email='personalisation-ci@example.org';
 if (select custom_name from public.shop_order_items where order_id=v_id)<>'JACKSON' then raise exception 'Custom name not saved on order line'; end if;
 if (select custom_number from public.shop_order_items where order_id=v_id)<>'10' then raise exception 'Custom number not saved on order line'; end if;
 if (select customization_fee_kes from public.shop_order_items where order_id=v_id)<>75 then raise exception 'Product-specific personalisation fee snapshot incorrect'; end if;
 if (select line_total_kes from public.shop_order_items where order_id=v_id)<>550 then raise exception 'Order line total did not include personalisation fee'; end if;
 if (select selected_color from public.shop_order_items where order_id=v_id) is not null then raise exception 'New public shop order should not store a colour choice'; end if;
end $snapshot$;
reset role;
