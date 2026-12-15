begin;

-- KREATIVE POD / club shop: real inventory per sellable size+colour combination.
-- Existing shop_products.stock_quantity is deliberately NOT migrated or reduced.
-- It remains unallocated stock until a manager explicitly creates/allocates variants.

create table if not exists public.shop_product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete restrict,
  size text not null default '',
  color text not null default '',
  sku text,
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shop_product_variants_combination_unique unique(product_id,size,color),
  constraint shop_product_variants_sku_unique unique(sku)
);
create index if not exists shop_product_variants_product_active_idx
  on public.shop_product_variants(product_id,active);
alter table public.shop_order_items
  add column if not exists variant_id uuid references public.shop_product_variants(id) on delete restrict;
create index if not exists shop_order_items_variant_id_idx
  on public.shop_order_items(variant_id) where variant_id is not null;

create table if not exists public.shop_variant_stock_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.shop_product_variants(id) on delete restrict,
  movement_type text not null check(movement_type in ('opening_stock','adjustment','sale')),
  quantity_change integer not null check(quantity_change <> 0),
  quantity_before integer not null check(quantity_before >= 0),
  quantity_after integer not null check(quantity_after >= 0),
  reason text not null check(length(btrim(reason)) between 2 and 500),
  order_id uuid references public.shop_orders(id) on delete restrict,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists shop_variant_stock_movements_lookup_idx
  on public.shop_variant_stock_movements(variant_id,created_at desc);

alter table public.shop_product_variants enable row level security;
alter table public.shop_variant_stock_movements enable row level security;
drop policy if exists shop_product_variants_public_read on public.shop_product_variants;
create policy shop_product_variants_public_read on public.shop_product_variants
  for select to anon,authenticated using(active and exists(
    select 1 from public.shop_products p where p.id=product_id and p.active
  ));
drop policy if exists shop_product_variants_manager_read on public.shop_product_variants;
create policy shop_product_variants_manager_read on public.shop_product_variants
  for select to authenticated using(private.shop_can_manage());
drop policy if exists shop_product_variants_manager_write on public.shop_product_variants;
create policy shop_product_variants_manager_write on public.shop_product_variants
  for all to authenticated using(private.shop_can_manage()) with check(private.shop_can_manage());
drop policy if exists shop_variant_movements_manager_read on public.shop_variant_stock_movements;
create policy shop_variant_movements_manager_read on public.shop_variant_stock_movements
  for select to authenticated using(private.shop_can_manage());
revoke all on public.shop_product_variants,public.shop_variant_stock_movements from anon,authenticated;
grant select on public.shop_product_variants to anon,authenticated;
grant select,insert,update,delete on public.shop_product_variants to authenticated;
grant select on public.shop_variant_stock_movements to authenticated;

create or replace function private.shop_record_variant_stock_movement()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_reason text; v_order uuid; v_type text;
begin
  if tg_op='INSERT' then
    if new.stock_quantity>0 then
      insert into public.shop_variant_stock_movements(variant_id,movement_type,quantity_change,quantity_before,quantity_after,reason,actor_id)
      values(new.id,'opening_stock',new.stock_quantity,0,new.stock_quantity,'Opening variant stock allocation',auth.uid());
    end if;
    return new;
  end if;
  if new.stock_quantity is distinct from old.stock_quantity then
    v_reason:=nullif(current_setting('app.shop_variant_stock_reason',true),'');
    v_order:=nullif(current_setting('app.shop_stock_order_id',true),'')::uuid;
    v_type:=case when v_order is not null then 'sale' else 'adjustment' end;
    insert into public.shop_variant_stock_movements(variant_id,movement_type,quantity_change,quantity_before,quantity_after,reason,order_id,actor_id)
    values(new.id,v_type,new.stock_quantity-old.stock_quantity,old.stock_quantity,new.stock_quantity,
      coalesce(v_reason,'Manager variant stock adjustment'),v_order,auth.uid());
  end if;
  return new;
end $$;
create or replace function private.shop_touch_variant_updated_at()
returns trigger language plpgsql set search_path=''
as $$ begin new.updated_at:=now(); return new; end $$;
revoke all on function private.shop_record_variant_stock_movement() from public,anon,authenticated;
revoke all on function private.shop_touch_variant_updated_at() from public,anon,authenticated;
drop trigger if exists shop_product_variants_touch_updated_at on public.shop_product_variants;
create trigger shop_product_variants_touch_updated_at
before update on public.shop_product_variants
for each row execute function private.shop_touch_variant_updated_at();
drop trigger if exists shop_variant_stock_movement_log on public.shop_product_variants;
create trigger shop_variant_stock_movement_log
after insert or update of stock_quantity on public.shop_product_variants
for each row execute function private.shop_record_variant_stock_movement();

create or replace function public.shop_adjust_variant_stock(
  _variant_id uuid,_quantity_change integer,_reason text
) returns integer language plpgsql security definer set search_path=''
as $$
declare v_stock integer;
begin
  if not private.shop_can_manage() then raise exception 'Not authorised'; end if;
  if _quantity_change=0 or abs(_quantity_change)>10000 then raise exception 'Invalid stock change'; end if;
  if length(btrim(coalesce(_reason,''))) not between 2 and 500 then raise exception 'A reason is required'; end if;
  perform set_config('app.shop_variant_stock_reason',btrim(_reason),true);
  update public.shop_product_variants
    set stock_quantity=stock_quantity+_quantity_change
    where id=_variant_id and stock_quantity+_quantity_change>=0
    returning stock_quantity into v_stock;
  if not found then raise exception 'Variant not found or stock cannot become negative'; end if;
  return v_stock;
end $$;
revoke all on function public.shop_adjust_variant_stock(uuid,integer,text) from public,anon;
grant execute on function public.shop_adjust_variant_stock(uuid,integer,text) to authenticated;

-- Checkout locks products and variants in deterministic order. Products with
-- configured size/colour options must use allocated variants; no aggregate-stock
-- fallback is allowed for them. Legacy products with no options remain compatible.
create or replace function public.shop_create_order(
 _items jsonb,_customer_name text,_customer_email text,_customer_phone text,
 _fulfillment text,_delivery_details text default ''
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_order public.shop_orders%rowtype; v_item jsonb; v_product public.shop_products%rowtype;
 v_variant public.shop_product_variants%rowtype; v_qty integer; v_total numeric(12,2):=0;
 v_available integer; v_variant_id uuid; v_size text; v_color text;
begin
 if jsonb_typeof(_items)<>'array' or jsonb_array_length(_items)<1 or jsonb_array_length(_items)>20 then raise exception 'Invalid basket'; end if;
 if length(btrim(coalesce(_customer_name,''))) not between 2 and 160
 or length(btrim(coalesce(_customer_email,''))) not between 5 and 254
 or _customer_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$'
 or length(btrim(coalesce(_customer_phone,''))) not between 7 and 32 then raise exception 'Valid customer name, email and phone are required'; end if;
 if _fulfillment not in ('pickup','delivery') then raise exception 'Invalid fulfillment method'; end if;
 if _fulfillment='delivery' and length(btrim(coalesce(_delivery_details,'')))<5 then raise exception 'Delivery details are required'; end if;
 if (select count(*) from public.shop_orders where customer_email=lower(btrim(_customer_email)) and status='pending_payment' and reservation_expires_at>now())>=3 then
   raise exception 'Too many active checkout reservations for this email; please complete or wait for an existing checkout to expire';
 end if;
 if exists(select 1 from jsonb_array_elements(_items) a group by a.value->>'product_id',coalesce(a.value->>'variant_id',''),coalesce(a.value->>'size',''),coalesce(a.value->>'color','') having count(*)>1) then raise exception 'Duplicate basket variant'; end if;

 for v_item in select value from jsonb_array_elements(_items) order by value->>'product_id' loop
   if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid product'; end if;
   v_qty:=(v_item->>'quantity')::integer;
   if v_qty<1 or v_qty>50 then raise exception 'Invalid quantity'; end if;
   select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid and active for update;
   if not found then raise exception 'A selected item is unavailable'; end if;
   v_size:=coalesce(v_item->>'size',''); v_color:=coalesce(v_item->>'color','');
   if coalesce(array_length(v_product.size_options,1),0)>0 and not (v_size=any(v_product.size_options)) then raise exception 'Choose a valid size'; end if;
   if coalesce(array_length(v_product.color_options,1),0)>0 and not (v_color=any(v_product.color_options)) then raise exception 'Choose a valid colour'; end if;
   if coalesce(array_length(v_product.size_options,1),0)>0 or coalesce(array_length(v_product.color_options,1),0)>0 then
     if coalesce(v_item->>'variant_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'This product requires an allocated size and colour variant'; end if;
     v_variant_id:=(v_item->>'variant_id')::uuid;
     select * into v_variant from public.shop_product_variants
       where id=v_variant_id and product_id=v_product.id and active and size=v_size and color=v_color for update;
     if not found then raise exception 'Selected size and colour combination is unavailable'; end if;
     select v_variant.stock_quantity-coalesce(sum(oi.quantity),0)::integer into v_available
       from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
       where oi.variant_id=v_variant.id and o.status='pending_payment' and o.reservation_expires_at>now();
     if v_available<v_qty then raise exception 'Selected size and colour has insufficient stock'; end if;
   else
     select v_product.stock_quantity-coalesce(sum(oi.quantity),0)::integer into v_available
       from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
       where oi.product_id=v_product.id and oi.variant_id is null and o.status='pending_payment' and o.reservation_expires_at>now();
     if v_available<v_qty then raise exception 'A selected item is unavailable or has insufficient stock'; end if;
   end if;
   v_total:=v_total+(v_product.price_kes+coalesce(v_product.customization_fee_kes,0)*case when coalesce((v_item->>'customize')::boolean,false) then 1 else 0 end)*v_qty;
 end loop;

 insert into public.shop_orders(customer_name,customer_email,customer_phone,fulfillment,delivery_details,amount_kes,reservation_expires_at)
 values(btrim(_customer_name),lower(btrim(_customer_email)),btrim(_customer_phone),_fulfillment,coalesce(_delivery_details,''),v_total,now()+interval '20 minutes')
 returning * into v_order;
 for v_item in select value from jsonb_array_elements(_items) loop
   select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid;
   v_qty:=(v_item->>'quantity')::integer; v_size:=coalesce(v_item->>'size',''); v_color:=coalesce(v_item->>'color','');
   v_variant_id:=nullif(v_item->>'variant_id','')::uuid;
   insert into public.shop_order_items(order_id,product_id,product_name,unit_price_kes,quantity,line_total_kes,selected_size,selected_color,variant_id,custom_name,custom_number,customization_fee_kes)
   values(v_order.id,v_product.id,v_product.name,v_product.price_kes,v_qty,v_product.price_kes*v_qty,
     nullif(v_size,''),nullif(v_color,''),v_variant_id,nullif(v_item->>'custom_name',''),nullif(v_item->>'custom_number',''),
     case when coalesce((v_item->>'customize')::boolean,false) then coalesce(v_product.customization_fee_kes,0) else 0 end);
 end loop;
 return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'amount_kes',v_order.amount_kes,'currency','KES','reservation_expires_at',v_order.reservation_expires_at);
end $$;
revoke all on function public.shop_create_order(jsonb,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.shop_create_order(jsonb,text,text,text,text,text) to service_role;

-- Payment finalization consumes the exact reserved variant. Late/failed orders
-- remain in payment_review when the exact selected stock is no longer available.
create or replace function public.shop_finalize_payment(
 _reference text,_amount_minor bigint,_currency text,_provider_payload jsonb
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_payment public.shop_payments%rowtype; v_order public.shop_orders%rowtype;
 v_item record; v_reserved integer; v_stock integer;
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
 for v_item in select product_id,variant_id,quantity from public.shop_order_items where order_id=v_order.id order by product_id,variant_id loop
   if v_item.variant_id is not null then
     select stock_quantity into v_stock from public.shop_product_variants where id=v_item.variant_id for update;
     select coalesce(sum(oi.quantity),0)::integer into v_reserved from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
       where oi.variant_id=v_item.variant_id and o.status='pending_payment' and o.reservation_expires_at>now() and o.id<>v_order.id;
   else
     select stock_quantity into v_stock from public.shop_products where id=v_item.product_id for update;
     select coalesce(sum(oi.quantity),0)::integer into v_reserved from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
       where oi.product_id=v_item.product_id and oi.variant_id is null and o.status='pending_payment' and o.reservation_expires_at>now() and o.id<>v_order.id;
   end if;
   if v_order.status in ('payment_failed','cancelled') or v_order.reservation_expires_at<=now() or v_order.status<>'pending_payment' then
     if coalesce(v_stock,0)-v_reserved<v_item.quantity then
       update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
       update public.shop_orders set status='payment_review' where id=v_order.id;
       return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Payment arrived after reservation expiry or cancellation; selected stock requires manual review');
     end if;
   end if;
 end loop;
 update public.shop_orders set status='paid',paid_at=now() where id=v_order.id;
 perform set_config('app.shop_stock_order_id',v_order.id::text,true);
 perform set_config('app.shop_variant_stock_reason','Stock deducted after verified Paystack payment',true);
 perform set_config('app.shop_stock_reason','Stock deducted after verified Paystack payment',true);
 for v_item in select product_id,variant_id,quantity from public.shop_order_items where order_id=v_order.id loop
   if v_item.variant_id is not null then
     update public.shop_product_variants set stock_quantity=stock_quantity-v_item.quantity
       where id=v_item.variant_id and stock_quantity>=v_item.quantity;
   else
     update public.shop_products set stock_quantity=stock_quantity-v_item.quantity,updated_at=now()
       where id=v_item.product_id and stock_quantity>=v_item.quantity;
   end if;
   if not found then raise exception 'Stock changed during payment finalization'; end if;
 end loop;
 perform set_config('app.shop_stock_order_id','',true);
 perform set_config('app.shop_variant_stock_reason','',true);
 perform set_config('app.shop_stock_reason','',true);
 update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
 return jsonb_build_object('status','paid','order_number',v_order.order_number,'already_finalized',false);
end $$;
revoke all on function public.shop_finalize_payment(text,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.shop_finalize_payment(text,bigint,text,jsonb) to service_role;

commit;
