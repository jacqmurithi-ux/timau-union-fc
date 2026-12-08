begin;

create table if not exists public.shop_product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete cascade,
  size_key text not null default '',
  color_key text not null default '',
  size_label text,
  color_label text,
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shop_product_variants_product_size_color_key unique(product_id,size_key,color_key)
);
create index if not exists shop_product_variants_product_idx on public.shop_product_variants(product_id);
alter table public.shop_product_variants enable row level security;
drop policy if exists "Public can read active product variant stock" on public.shop_product_variants;
create policy "Public can read active product variant stock" on public.shop_product_variants
 for select to anon,authenticated using (exists(select 1 from public.shop_products p where p.id=product_id and p.active=true));
grant select on public.shop_product_variants to anon,authenticated;
revoke insert,update,delete on public.shop_product_variants from anon,authenticated;

alter table public.shop_stock_movements
 add column if not exists variant_id uuid references public.shop_product_variants(id) on delete set null,
 add column if not exists variant_size text,
 add column if not exists variant_color text;

create or replace function public.shop_set_variant_opening_stock(_product_id uuid,_variants jsonb)
returns integer language plpgsql security definer set search_path=''
as $fn$
declare
 p public.shop_products%rowtype; v jsonb; s text; c text; q integer; total integer:=0; expected integer;
begin
 if not private.shop_can_manage() then raise exception 'Not authorised'; end if;
 if jsonb_typeof(_variants)<>'array' or jsonb_array_length(_variants)<1 or jsonb_array_length(_variants)>100 then raise exception 'Provide the opening stock for every available variant'; end if;
 select * into p from public.shop_products where id=_product_id for update;
 if not found then raise exception 'Product not found'; end if;
 if exists(select 1 from public.shop_product_variants where product_id=_product_id) then raise exception 'Variant stock is already configured; use stock adjustments instead'; end if;
 expected:=greatest(1,cardinality(p.size_options))*greatest(1,cardinality(p.color_options));
 if jsonb_array_length(_variants)<>expected then raise exception 'Enter a quantity for every size and colour combination'; end if;
 for v in select value from jsonb_array_elements(_variants) loop
  s:=coalesce(nullif(btrim(v->>'size'),''),'');
  c:=coalesce(nullif(btrim(v->>'color'),''),'');
  q:=coalesce((v->>'quantity')::integer,-1);
  if q<0 or q>100000 then raise exception 'Variant quantities must be whole numbers from 0 to 100000'; end if;
  if (cardinality(p.size_options)>0 and not (s=any(p.size_options))) or (cardinality(p.size_options)=0 and s<>'') then raise exception 'Invalid size in variant stock'; end if;
  if (cardinality(p.color_options)>0 and not (c=any(p.color_options))) or (cardinality(p.color_options)=0 and c<>'') then raise exception 'Invalid colour in variant stock'; end if;
  insert into public.shop_product_variants(product_id,size_key,color_key,size_label,color_label,stock_quantity)
  values(_product_id,s,c,nullif(s,''),nullif(c,''),q);
  total:=total+q;
 end loop;
 if (select count(*) from public.shop_product_variants where product_id=_product_id)<>expected then raise exception 'Duplicate or missing size/colour combination'; end if;
 perform set_config('app.shop_stock_reason','Opening variant stock recorded',true);
 update public.shop_products set stock_quantity=total,updated_at=now() where id=_product_id;
 return total;
end $fn$;
revoke all on function public.shop_set_variant_opening_stock(uuid,jsonb) from public,anon;
grant execute on function public.shop_set_variant_opening_stock(uuid,jsonb) to authenticated,service_role;

create or replace function public.shop_adjust_variant_stock(_variant_id uuid,_quantity_change integer,_reason text)
returns integer language plpgsql security definer set search_path=''
as $fn$
declare v public.shop_product_variants%rowtype; n integer; reserved integer;
begin
 if not private.shop_can_manage() then raise exception 'Not authorised'; end if;
 if _quantity_change=0 or abs(_quantity_change)>10000 then raise exception 'Enter a stock change between -10000 and 10000, excluding zero'; end if;
 if length(btrim(coalesce(_reason,''))) not between 2 and 500 then raise exception 'A reason is required for every stock movement'; end if;
 select * into v from public.shop_product_variants where id=_variant_id for update;
 if not found then raise exception 'Variant not found'; end if;
 select coalesce(sum(oi.quantity),0)::integer into reserved
 from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
 where oi.product_id=v.product_id and coalesce(oi.selected_size,'')=v.size_key and coalesce(oi.selected_color,'')=v.color_key
 and o.status='pending_payment' and o.reservation_expires_at>now();
 if v.stock_quantity+_quantity_change<reserved then raise exception 'This change would reduce stock below quantities reserved for checkout'; end if;
 update public.shop_product_variants set stock_quantity=stock_quantity+_quantity_change,updated_at=now() where id=_variant_id returning stock_quantity into n;
 perform set_config('app.shop_stock_reason',btrim(_reason),true);
 update public.shop_products set stock_quantity=stock_quantity+_quantity_change,updated_at=now() where id=v.product_id;
 insert into public.shop_stock_movements(product_id,variant_id,variant_size,variant_color,movement_type,quantity_change,quantity_before,quantity_after,reason,actor_id)
 values(v.product_id,v.id,nullif(v.size_key,''),nullif(v.color_key,''),'variant_adjustment',_quantity_change,v.stock_quantity,n,btrim(_reason),auth.uid());
 return n;
end $fn$;
revoke all on function public.shop_adjust_variant_stock(uuid,integer,text) from public,anon;
grant execute on function public.shop_adjust_variant_stock(uuid,integer,text) to authenticated,service_role;

create or replace function public.shop_create_order(_items jsonb,_customer_name text,_customer_email text,_customer_phone text,_fulfillment text,_delivery_details text default '')
returns jsonb language plpgsql security definer set search_path=''
as $order$
declare
 v_order public.shop_orders%rowtype; v_item jsonb; v_product public.shop_products%rowtype; v_qty integer;
 v_total numeric(12,2):=0; v_product_id uuid; v_available integer; v_size text; v_color text;
 v_custom_name text; v_custom_number text; v_customize boolean; v_custom_fee numeric(12,2); v_variant public.shop_product_variants%rowtype; v_needed integer;
begin
 if jsonb_typeof(_items)<>'array' or jsonb_array_length(_items)<1 or jsonb_array_length(_items)>20 then raise exception 'Invalid basket'; end if;
 if length(btrim(coalesce(_customer_name,''))) not between 2 and 160 or length(btrim(coalesce(_customer_email,''))) not between 5 and 254 or _customer_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$' or length(btrim(coalesce(_customer_phone,''))) not between 7 and 32 then raise exception 'Valid customer name, email and phone are required'; end if;
 if _fulfillment not in ('pickup','delivery') then raise exception 'Invalid fulfillment method'; end if;
 if _fulfillment='delivery' and length(btrim(coalesce(_delivery_details,'')))<5 then raise exception 'Delivery details are required'; end if;
 if (select count(*) from public.shop_orders where customer_email=lower(btrim(_customer_email)) and status='pending_payment' and reservation_expires_at>now())>=3 then raise exception 'Too many active checkout reservations for this email; please complete or wait for an existing checkout to expire'; end if;
 if exists(select 1 from jsonb_array_elements(_items) a group by a.value->>'product_id',coalesce(a.value->>'size',''),coalesce(a.value->>'color',''),coalesce(a.value->>'custom_name',''),coalesce(a.value->>'custom_number','') having count(*)>1) then raise exception 'Duplicate basket item'; end if;
 for v_item in select value from jsonb_array_elements(_items) order by value->>'product_id' loop
  if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid product'; end if;
  v_product_id:=(v_item->>'product_id')::uuid; v_qty:=(v_item->>'quantity')::integer;
  v_size:=nullif(btrim(v_item->>'size'),''); v_color:=nullif(btrim(v_item->>'color'),'');
  v_custom_name:=nullif(btrim(v_item->>'custom_name'),''); v_custom_number:=nullif(btrim(v_item->>'custom_number'),''); v_customize:=coalesce((v_item->>'customize')::boolean,false);
  if v_qty<1 or v_qty>50 then raise exception 'Invalid quantity'; end if;
  select * into v_product from public.shop_products where id=v_product_id and active for update;
  if not found then raise exception 'A selected item is unavailable'; end if;
  if cardinality(v_product.size_options)>0 and (v_size is null or not (v_size=any(v_product.size_options))) then raise exception 'Choose an available size for %',v_product.name; end if;
  if cardinality(v_product.size_options)=0 and v_size is not null then raise exception 'This product does not offer size selection'; end if;
  if cardinality(v_product.color_options)>0 and (v_color is null or not (v_color=any(v_product.color_options))) then raise exception 'Choose an available colour for %',v_product.name; end if;
  if cardinality(v_product.color_options)=0 and v_color is not null then raise exception 'This product does not offer colour selection'; end if;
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
  if exists(select 1 from public.shop_product_variants where product_id=v_product_id) then
   select * into v_variant from public.shop_product_variants where product_id=v_product_id and size_key=coalesce(v_size,'') and color_key=coalesce(v_color,'') for update;
   if not found then raise exception 'This size and colour combination is not stocked'; end if;
   select coalesce(sum(oi.quantity),0)::integer into v_available from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id where oi.product_id=v_product_id and coalesce(oi.selected_size,'')=v_variant.size_key and coalesce(oi.selected_color,'')=v_variant.color_key and o.status='pending_payment' and o.reservation_expires_at>now();
   select coalesce(sum((x.value->>'quantity')::integer),0)::integer into v_needed from jsonb_array_elements(_items) x(value) where (x.value->>'product_id')::uuid=v_product_id and coalesce(x.value->>'size','')=v_variant.size_key and coalesce(x.value->>'color','')=v_variant.color_key;
   if v_variant.stock_quantity-v_available<v_needed then raise exception 'Insufficient stock for % / % / %',v_product.name,coalesce(v_size,'Standard'),coalesce(v_color,'Standard'); end if;
  else
   select coalesce(sum(oi.quantity),0)::integer into v_available from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id where oi.product_id=v_product_id and o.status='pending_payment' and o.reservation_expires_at>now();
   select coalesce(sum((x.value->>'quantity')::integer),0)::integer into v_needed from jsonb_array_elements(_items) x(value) where (x.value->>'product_id')::uuid=v_product_id;
   if v_product.stock_quantity-v_available<v_needed then raise exception 'A selected item is unavailable or has insufficient stock'; end if;
  end if;
  v_total:=v_total+(v_product.price_kes+v_custom_fee)*v_qty;
 end loop;
 insert into public.shop_orders(customer_name,customer_email,customer_phone,fulfillment,delivery_details,amount_kes,reservation_expires_at)
 values(btrim(_customer_name),lower(btrim(_customer_email)),btrim(_customer_phone),_fulfillment,coalesce(_delivery_details,''),v_total,now()+interval '20 minutes') returning * into v_order;
 for v_item in select value from jsonb_array_elements(_items) loop
  v_qty:=(v_item->>'quantity')::integer; v_size:=nullif(btrim(v_item->>'size'),''); v_color:=nullif(btrim(v_item->>'color'),'');
  v_custom_name:=nullif(btrim(v_item->>'custom_name'),''); v_custom_number:=nullif(btrim(v_item->>'custom_number'),''); v_customize:=coalesce((v_item->>'customize')::boolean,false);
  select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid;
  v_custom_fee:=case when v_customize then v_product.customization_fee_kes else 0 end;
  insert into public.shop_order_items(order_id,product_id,product_name,unit_price_kes,quantity,line_total_kes,selected_size,selected_color,custom_name,custom_number,customization_fee_kes)
  values(v_order.id,v_product.id,v_product.name,v_product.price_kes,v_qty,(v_product.price_kes+v_custom_fee)*v_qty,v_size,v_color,case when v_customize then v_custom_name end,case when v_customize then v_custom_number end,v_custom_fee);
 end loop;
 return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'amount_kes',v_order.amount_kes,'currency','KES','reservation_expires_at',v_order.reservation_expires_at);
end $order$;
revoke all on function public.shop_create_order(jsonb,text,text,text,text,text) from public,anon;
grant execute on function public.shop_create_order(jsonb,text,text,text,text,text) to service_role;

create or replace function public.shop_finalize_payment(_reference text,_amount_minor bigint,_currency text,_provider_payload jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $finalize$
declare
 v_payment public.shop_payments%rowtype; v_order public.shop_orders%rowtype; v_item record; v_reserved integer; v_variant public.shop_product_variants%rowtype;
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
 for v_item in select product_id,coalesce(selected_size,'') size_key,coalesce(selected_color,'') color_key,sum(quantity)::integer quantity from public.shop_order_items where order_id=v_order.id group by product_id,coalesce(selected_size,''),coalesce(selected_color,'') order by product_id,size_key,color_key loop
  perform 1 from public.shop_products where id=v_item.product_id for update;
  if exists(select 1 from public.shop_product_variants where product_id=v_item.product_id) then
   select * into v_variant from public.shop_product_variants where product_id=v_item.product_id and size_key=v_item.size_key and color_key=v_item.color_key for update;
   if not found then
    update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
    update public.shop_orders set status='payment_review' where id=v_order.id;
    return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Selected stock variant is missing; manual review required');
   end if;
   select coalesce(sum(oi.quantity),0)::integer into v_reserved from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id where oi.product_id=v_item.product_id and coalesce(oi.selected_size,'')=v_item.size_key and coalesce(oi.selected_color,'')=v_item.color_key and o.status='pending_payment' and o.reservation_expires_at>now() and o.id<>v_order.id;
   if (v_order.reservation_expires_at<=now() or v_order.status<>'pending_payment') and v_variant.stock_quantity-v_reserved<v_item.quantity then
    update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
    update public.shop_orders set status='payment_review' where id=v_order.id;
    return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Payment received after reservation expiry; stock requires manual review');
   end if;
  else
   select coalesce(sum(oi.quantity),0)::integer into v_reserved from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id where oi.product_id=v_item.product_id and o.status='pending_payment' and o.reservation_expires_at>now() and o.id<>v_order.id;
   if (v_order.reservation_expires_at<=now() or v_order.status<>'pending_payment') and (select stock_quantity from public.shop_products where id=v_item.product_id)-v_reserved<v_item.quantity then
    update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
    update public.shop_orders set status='payment_review' where id=v_order.id;
    return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Payment received after reservation expiry; stock requires manual review');
   end if;
  end if;
 end loop;
 update public.shop_orders set status='paid',paid_at=now() where id=v_order.id;
 perform set_config('app.shop_stock_order_id',v_order.id::text,true);
 perform set_config('app.shop_stock_reason','Stock deducted after verified Paystack payment',true);
 for v_item in select product_id,coalesce(selected_size,'') size_key,coalesce(selected_color,'') color_key,sum(quantity)::integer quantity from public.shop_order_items where order_id=v_order.id group by product_id,coalesce(selected_size,''),coalesce(selected_color,'') order by product_id,size_key,color_key loop
  if exists(select 1 from public.shop_product_variants where product_id=v_item.product_id) then
   update public.shop_product_variants set stock_quantity=stock_quantity-v_item.quantity,updated_at=now() where product_id=v_item.product_id and size_key=v_item.size_key and color_key=v_item.color_key and stock_quantity>=v_item.quantity;
   if not found then raise exception 'Variant stock changed during payment finalization'; end if;
   insert into public.shop_stock_movements(product_id,variant_id,variant_size,variant_color,movement_type,quantity_change,quantity_before,quantity_after,reason,order_id)
   select v_item.product_id,id,nullif(size_key,''),nullif(color_key,''),'sale',-v_item.quantity,stock_quantity+v_item.quantity,stock_quantity,'Stock deducted after verified Paystack payment',v_order.id from public.shop_product_variants where product_id=v_item.product_id and size_key=v_item.size_key and color_key=v_item.color_key;
   update public.shop_products set stock_quantity=stock_quantity-v_item.quantity,updated_at=now() where id=v_item.product_id and stock_quantity>=v_item.quantity;
   if not found then raise exception 'Aggregate stock changed during payment finalization'; end if;
  else
   update public.shop_products set stock_quantity=stock_quantity-v_item.quantity,updated_at=now() where id=v_item.product_id and stock_quantity>=v_item.quantity;
   if not found then raise exception 'Stock changed during payment finalization'; end if;
  end if;
 end loop;
 perform set_config('app.shop_stock_order_id','',true); perform set_config('app.shop_stock_reason','',true);
 update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
 return jsonb_build_object('status','paid','order_number',v_order.order_number,'already_finalized',false);
end $finalize$;
revoke all on function public.shop_finalize_payment(text,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.shop_finalize_payment(text,bigint,text,jsonb) to service_role;

commit;
