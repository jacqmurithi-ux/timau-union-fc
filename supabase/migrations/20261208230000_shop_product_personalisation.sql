begin;
alter table public.shop_products
  add column if not exists customization_enabled boolean not null default false,
  add column if not exists customization_fee_kes numeric(12,2);
alter table public.shop_products drop constraint if exists shop_products_customization_fee_check;
alter table public.shop_products add constraint shop_products_customization_fee_check
  check ((customization_fee_kes is null or customization_fee_kes >= 0)
    and (customization_enabled = false or customization_fee_kes is not null));
alter table public.shop_order_items
  add column if not exists custom_name text,
  add column if not exists custom_number text,
  add column if not exists customization_fee_kes numeric(12,2) not null default 0;
alter table public.shop_order_items drop constraint if exists shop_order_items_customization_check;
alter table public.shop_order_items add constraint shop_order_items_customization_check
  check (customization_fee_kes >= 0
    and (custom_name is null or length(custom_name) between 1 and 10)
    and (custom_number is null or custom_number ~ '^[0-9]{1,2}$'));
grant update(customization_enabled,customization_fee_kes) on public.shop_products to authenticated;

create or replace function public.shop_create_order(_items jsonb,_customer_name text,_customer_email text,_customer_phone text,_fulfillment text,_delivery_details text default '')
returns jsonb language plpgsql security definer set search_path=''
as $order$
declare
 v_order public.shop_orders%rowtype; v_item jsonb; v_product public.shop_products%rowtype; v_qty integer;
 v_total numeric(12,2):=0; v_product_id uuid; v_available integer; v_size text;
 v_custom_name text; v_custom_number text; v_customize boolean; v_custom_fee numeric(12,2);
begin
 if jsonb_typeof(_items)<>'array' or jsonb_array_length(_items)<1 or jsonb_array_length(_items)>20 then raise exception 'Invalid basket'; end if;
 if length(btrim(coalesce(_customer_name,''))) not between 2 and 160 or length(btrim(coalesce(_customer_email,''))) not between 5 and 254 or _customer_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$' or length(btrim(coalesce(_customer_phone,''))) not between 7 and 32 then raise exception 'Valid customer name, email and phone are required'; end if;
 if _fulfillment not in ('pickup','delivery') then raise exception 'Invalid fulfillment method'; end if;
 if _fulfillment='delivery' and length(btrim(coalesce(_delivery_details,'')))<5 then raise exception 'Delivery details are required'; end if;
 if (select count(*) from public.shop_orders where customer_email=lower(btrim(_customer_email)) and status='pending_payment' and reservation_expires_at>now())>=3 then raise exception 'Too many active checkout reservations for this email; please complete or wait for an existing checkout to expire'; end if;
 if exists(select 1 from jsonb_array_elements(_items) a group by a.value->>'product_id',coalesce(a.value->>'size',''),coalesce(a.value->>'custom_name',''),coalesce(a.value->>'custom_number','') having count(*)>1) then raise exception 'Duplicate basket item'; end if;
 for v_item in select value from jsonb_array_elements(_items) order by value->>'product_id' loop
  if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid product'; end if;
  v_product_id:=(v_item->>'product_id')::uuid; v_qty:=(v_item->>'quantity')::integer;
  v_size:=nullif(btrim(v_item->>'size'),''); v_custom_name:=nullif(btrim(v_item->>'custom_name'),'');
  v_custom_number:=nullif(btrim(v_item->>'custom_number'),''); v_customize:=coalesce((v_item->>'customize')::boolean,false);
  if v_qty<1 or v_qty>50 then raise exception 'Invalid quantity'; end if;
  select * into v_product from public.shop_products where id=v_product_id and active for update;
  if not found then raise exception 'A selected item is unavailable'; end if;
  if cardinality(v_product.size_options)>0 and (v_size is null or not (v_size=any(v_product.size_options))) then raise exception 'Choose an available size for %',v_product.name; end if;
  if cardinality(v_product.size_options)=0 and v_size is not null then raise exception 'This product does not offer size selection'; end if;
  if v_customize then
   if not v_product.customization_enabled then raise exception 'Personalisation is not available for %',v_product.name; end if;
   if v_custom_name is null and v_custom_number is null then raise exception 'Enter a name, a number, or both for personalisation'; end if;
   if v_custom_name is not null and length(v_custom_name)>10 then raise exception 'Personalised name must be no more than 10 characters'; end if;
   if v_custom_number is not null and v_custom_number !~ '^[0-9]{1,2}$' then raise exception 'Personalised number must contain one or two digits'; end if;
   v_custom_fee:=v_product.customization_fee_kes;
  else
   if v_custom_name is not null or v_custom_number is not null then raise exception 'Personalisation details require the Custom option'; end if;
   v_custom_fee:=0;
  end if;
  select coalesce(sum(oi.quantity),0)::integer into v_available from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id where oi.product_id=v_product_id and o.status='pending_payment' and o.reservation_expires_at>now();
  if v_product.stock_quantity-v_available < (select sum((elem.value->>'quantity')::integer) from jsonb_array_elements(_items) as elem(value) where (elem.value->>'product_id')::uuid=v_product_id) then raise exception 'A selected item is unavailable or has insufficient stock'; end if;
  v_total:=v_total+(v_product.price_kes+v_custom_fee)*v_qty;
 end loop;
 insert into public.shop_orders(customer_name,customer_email,customer_phone,fulfillment,delivery_details,amount_kes,reservation_expires_at)
 values(btrim(_customer_name),lower(btrim(_customer_email)),btrim(_customer_phone),_fulfillment,coalesce(_delivery_details,''),v_total,now()+interval '20 minutes') returning * into v_order;
 for v_item in select value from jsonb_array_elements(_items) loop
  v_qty:=(v_item->>'quantity')::integer; v_size:=nullif(btrim(v_item->>'size'),'');
  v_custom_name:=nullif(btrim(v_item->>'custom_name'),''); v_custom_number:=nullif(btrim(v_item->>'custom_number'),'');
  v_customize:=coalesce((v_item->>'customize')::boolean,false);
  select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid;
  v_custom_fee:=case when v_customize then v_product.customization_fee_kes else 0 end;
  insert into public.shop_order_items(order_id,product_id,product_name,unit_price_kes,quantity,line_total_kes,selected_size,selected_color,custom_name,custom_number,customization_fee_kes)
  values(v_order.id,v_product.id,v_product.name,v_product.price_kes,v_qty,(v_product.price_kes+v_custom_fee)*v_qty,v_size,null,
    case when v_customize then v_custom_name else null end,
    case when v_customize then v_custom_number else null end,v_custom_fee);
 end loop;
 return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'amount_kes',v_order.amount_kes,'currency','KES','reservation_expires_at',v_order.reservation_expires_at);
end $order$;
revoke all on function public.shop_create_order(jsonb,text,text,text,text,text) from public,anon;
grant execute on function public.shop_create_order(jsonb,text,text,text,text,text) to service_role;
commit;
