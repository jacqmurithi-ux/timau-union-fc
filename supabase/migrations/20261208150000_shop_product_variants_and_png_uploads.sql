begin;
alter table public.shop_products add column if not exists size_options text[] not null default '{}', add column if not exists color_options text[] not null default '{}';
alter table public.shop_products drop constraint if exists shop_products_category_check;
alter table public.shop_products add constraint shop_products_category_check check (category in ('Jerseys & Match Kits','Training Wear','Round Neck T-Shirts','Polo Collection','Fan Merchandise','Accessories','Football Equipment','Test Items','Other'));
alter table public.shop_products drop constraint if exists shop_products_size_options_check;
alter table public.shop_products add constraint shop_products_size_options_check check (cardinality(size_options)<=10 and size_options <@ array['Small','Medium','Large','2XL','3XL']::text[]);
alter table public.shop_products drop constraint if exists shop_products_color_options_check;
alter table public.shop_products add constraint shop_products_color_options_check check (cardinality(color_options)<=20 and array_position(color_options,'') is null);
alter table public.shop_order_items add column if not exists selected_size text, add column if not exists selected_color text;
grant update(size_options,color_options) on public.shop_products to authenticated;

create or replace function public.shop_create_order(_items jsonb,_customer_name text,_customer_email text,_customer_phone text,_fulfillment text,_delivery_details text default '')
returns jsonb language plpgsql security definer set search_path=''
as $order$
declare
 v_order public.shop_orders%rowtype; v_item jsonb; v_product public.shop_products%rowtype; v_qty integer;
 v_total numeric(12,2):=0; v_product_id uuid; v_available integer; v_size text; v_color text;
begin
 if jsonb_typeof(_items)<>'array' or jsonb_array_length(_items)<1 or jsonb_array_length(_items)>20 then raise exception 'Invalid basket'; end if;
 if length(btrim(coalesce(_customer_name,''))) not between 2 and 160 or length(btrim(coalesce(_customer_email,''))) not between 5 and 254 or _customer_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$' or length(btrim(coalesce(_customer_phone,''))) not between 7 and 32 then raise exception 'Valid customer name, email and phone are required'; end if;
 if _fulfillment not in ('pickup','delivery') then raise exception 'Invalid fulfillment method'; end if;
 if _fulfillment='delivery' and length(btrim(coalesce(_delivery_details,'')))<5 then raise exception 'Delivery details are required'; end if;
 if (select count(*) from public.shop_orders where customer_email=lower(btrim(_customer_email)) and status='pending_payment' and reservation_expires_at>now())>=3 then raise exception 'Too many active checkout reservations for this email; please complete or wait for an existing checkout to expire'; end if;
 if exists(select 1 from jsonb_array_elements(_items) a group by a.value->>'product_id',coalesce(a.value->>'size',''),coalesce(a.value->>'color','') having count(*)>1) then raise exception 'Duplicate basket item'; end if;
 for v_item in select value from jsonb_array_elements(_items) order by value->>'product_id' loop
  if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid product'; end if;
  v_product_id:=(v_item->>'product_id')::uuid; v_qty:=(v_item->>'quantity')::integer; v_size:=nullif(btrim(v_item->>'size'),''); v_color:=nullif(btrim(v_item->>'color'),'');
  if v_qty<1 or v_qty>50 then raise exception 'Invalid quantity'; end if;
  select * into v_product from public.shop_products where id=v_product_id and active for update;
  if not found then raise exception 'A selected item is unavailable'; end if;
  if cardinality(v_product.size_options)>0 and (v_size is null or not (v_size=any(v_product.size_options))) then raise exception 'Choose an available size for %',v_product.name; end if;
  if cardinality(v_product.size_options)=0 and v_size is not null then raise exception 'This product does not offer size selection'; end if;
  if cardinality(v_product.color_options)>0 and (v_color is null or not (v_color=any(v_product.color_options))) then raise exception 'Choose an available colour for %',v_product.name; end if;
  if cardinality(v_product.color_options)=0 and v_color is not null then raise exception 'This product does not offer colour selection'; end if;
  select coalesce(sum(oi.quantity),0)::integer into v_available from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id where oi.product_id=v_product_id and o.status='pending_payment' and o.reservation_expires_at>now();
  if v_product.stock_quantity-v_available < (select sum((elem.value->>'quantity')::integer) from jsonb_array_elements(_items) as elem(value) where (elem.value->>'product_id')::uuid=v_product_id) then raise exception 'A selected item is unavailable or has insufficient stock'; end if;
  v_total:=v_total+v_product.price_kes*v_qty;
 end loop;
 insert into public.shop_orders(customer_name,customer_email,customer_phone,fulfillment,delivery_details,amount_kes,reservation_expires_at) values(btrim(_customer_name),lower(btrim(_customer_email)),btrim(_customer_phone),_fulfillment,coalesce(_delivery_details,''),v_total,now()+interval '20 minutes') returning * into v_order;
 for v_item in select value from jsonb_array_elements(_items) loop
  v_qty:=(v_item->>'quantity')::integer; v_size:=nullif(btrim(v_item->>'size'),''); v_color:=nullif(btrim(v_item->>'color'),'');
  select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid;
  insert into public.shop_order_items(order_id,product_id,product_name,unit_price_kes,quantity,line_total_kes,selected_size,selected_color) values(v_order.id,v_product.id,v_product.name,v_product.price_kes,v_qty,v_product.price_kes*v_qty,v_size,v_color);
 end loop;
 return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'amount_kes',v_order.amount_kes,'currency','KES','reservation_expires_at',v_order.reservation_expires_at);
end $order$;
revoke all on function public.shop_create_order(jsonb,text,text,text,text,text) from public,anon;
grant execute on function public.shop_create_order(jsonb,text,text,text,text,text) to service_role;

do $storage$
begin
 if to_regclass('storage.buckets') is not null then
  execute $sql$update storage.buckets set allowed_mime_types=array['image/png']::text[] where id in ('shop-product-images','shop-product-artwork')$sql$;
 end if;
end $storage$;


-- Aggregate order lines by product for reservation validation and stock deduction.
-- This matters when one basket contains multiple sizes/colours of the same item.
create or replace function public.shop_finalize_payment(_reference text,_amount_minor bigint,_currency text,_provider_payload jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $finalize$
declare
 v_payment public.shop_payments%rowtype; v_order public.shop_orders%rowtype; v_item record; v_reserved integer;
begin
 select * into v_payment from public.shop_payments where reference=_reference for update;
 if not found then raise exception 'Unknown payment reference'; end if;
 if _currency<>'KES' or _amount_minor<>round(v_payment.amount_kes*100)::bigint then raise exception 'Payment amount or currency mismatch'; end if;
 select * into v_order from public.shop_orders where id=v_payment.order_id for update;
 if v_order.status in ('paid','fulfilled','payment_review') then return jsonb_build_object('status',v_order.status,'order_number',v_order.order_number,'already_finalized',true); end if;
 if not exists(select 1 from public.shop_order_items where order_id=v_order.id) then
  update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
  update public.shop_orders set status='payment_review' where id=v_order.id;
  return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Verified payment belongs to an order with no items; manual review required');
 end if;
 if v_order.status in ('payment_failed','cancelled') then
  update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
  update public.shop_orders set status='payment_review' where id=v_order.id;
  return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Successful payment arrived for a failed or cancelled order; manual review required');
 end if;
 for v_item in select product_id,sum(quantity)::integer as quantity from public.shop_order_items where order_id=v_order.id group by product_id order by product_id loop
  perform 1 from public.shop_products where id=v_item.product_id for update;
  select coalesce(sum(oi.quantity),0)::integer into v_reserved from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id where oi.product_id=v_item.product_id and o.status='pending_payment' and o.reservation_expires_at>now() and o.id<>v_order.id;
  if v_order.reservation_expires_at<=now() or v_order.status<>'pending_payment' then
   if (select stock_quantity from public.shop_products where id=v_item.product_id)-v_reserved<v_item.quantity then
    update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
    update public.shop_orders set status='payment_review' where id=v_order.id;
    return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Payment received after reservation expiry; stock requires manual review');
   end if;
  end if;
 end loop;
 update public.shop_orders set status='paid',paid_at=now() where id=v_order.id;
 perform set_config('app.shop_stock_order_id',v_order.id::text,true);
 perform set_config('app.shop_stock_reason','Stock deducted after verified Paystack payment',true);
 for v_item in select product_id,sum(quantity)::integer as quantity from public.shop_order_items where order_id=v_order.id group by product_id loop
  update public.shop_products set stock_quantity=stock_quantity-v_item.quantity,updated_at=now() where id=v_item.product_id and stock_quantity>=v_item.quantity;
  if not found then raise exception 'Stock changed during payment finalization'; end if;
 end loop;
 perform set_config('app.shop_stock_order_id','',true); perform set_config('app.shop_stock_reason','',true);
 update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
 return jsonb_build_object('status','paid','order_number',v_order.order_number,'already_finalized',false);
end $finalize$;
revoke all on function public.shop_finalize_payment(text,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.shop_finalize_payment(text,bigint,text,jsonb) to service_role;

commit;