begin;

-- Add a controlled catalogue taxonomy without changing existing products.
alter table public.shop_products
  add column if not exists category text not null default 'Other';
alter table public.shop_products drop constraint if exists shop_products_category_check;
alter table public.shop_products add constraint shop_products_category_check
  check (category in ('Jerseys & Match Kits','Training Wear','Fan Merchandise','Accessories','Football Equipment','Test Items','Other'));

-- Immutable stock movement history. Every opening balance, adjustment and sale
-- is recorded by a database trigger, including the before/after quantity.
create table if not exists public.shop_stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete restrict,
  movement_type text not null check (movement_type in ('opening_stock','adjustment','sale')),
  quantity_change integer not null check (quantity_change <> 0),
  quantity_before integer not null check (quantity_before >= 0),
  quantity_after integer not null check (quantity_after >= 0),
  reason text not null check (length(btrim(reason)) between 2 and 500),
  order_id uuid references public.shop_orders(id) on delete restrict,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists shop_stock_movements_product_time_idx
  on public.shop_stock_movements(product_id, created_at desc);
alter table public.shop_stock_movements enable row level security;
drop policy if exists shop_stock_movements_manager_read on public.shop_stock_movements;
create policy shop_stock_movements_manager_read on public.shop_stock_movements
  for select to authenticated using (private.shop_can_manage());
revoke all on public.shop_stock_movements from anon, authenticated;
grant select on public.shop_stock_movements to authenticated;

-- The ledger is append-only for all application roles. The SECURITY DEFINER
-- stock logger is the only normal write path; order deletion cannot detach history.
create or replace function private.shop_stock_movements_immutable()
returns trigger language plpgsql set search_path=''
as $immutable$
begin
  raise exception 'Stock movement history is immutable';
end $immutable$;
revoke all on function private.shop_stock_movements_immutable() from public,anon,authenticated;
drop trigger if exists shop_stock_movements_no_update on public.shop_stock_movements;
create trigger shop_stock_movements_no_update
  before update or delete on public.shop_stock_movements
  for each row execute function private.shop_stock_movements_immutable();
revoke insert, update, delete, truncate on public.shop_stock_movements from public,anon,authenticated,service_role;

create or replace function private.shop_log_stock_movement()
returns trigger language plpgsql security definer set search_path=''
as $movement$
declare
  v_reason text;
  v_order_id uuid;
  v_type text;
begin
  if tg_op = 'INSERT' then
    if new.stock_quantity > 0 then
      insert into public.shop_stock_movements
        (product_id,movement_type,quantity_change,quantity_before,quantity_after,reason,actor_id)
      values (new.id,'opening_stock',new.stock_quantity,0,new.stock_quantity,
        'Opening stock recorded when product was created',auth.uid());
    end if;
    return new;
  end if;
  if new.stock_quantity is distinct from old.stock_quantity then
    v_reason := nullif(current_setting('app.shop_stock_reason',true),'');
    v_order_id := nullif(current_setting('app.shop_stock_order_id',true),'')::uuid;
    if v_order_id is not null then
      v_type := 'sale';
      v_reason := coalesce(v_reason,'Stock deducted after verified payment');
    else
      v_type := 'adjustment';
      v_reason := coalesce(v_reason,'Stock quantity updated');
    end if;
    insert into public.shop_stock_movements
      (product_id,movement_type,quantity_change,quantity_before,quantity_after,reason,order_id,actor_id)
    values (new.id,v_type,new.stock_quantity-old.stock_quantity,old.stock_quantity,
      new.stock_quantity,v_reason,v_order_id,auth.uid());
  end if;
  return new;
end $movement$;
revoke all on function private.shop_log_stock_movement() from public,anon,authenticated;
drop trigger if exists shop_products_stock_movement_log on public.shop_products;
create trigger shop_products_stock_movement_log
  after insert or update of stock_quantity on public.shop_products
  for each row execute function private.shop_log_stock_movement();

-- Stock can no longer be edited directly through the browser. Managers use
-- this audited RPC and provide a reason for every movement.
revoke update on public.shop_products from authenticated;
grant update(name,description,image_url,price_kes,category,active) on public.shop_products to authenticated;

create or replace function public.shop_adjust_stock(_product_id uuid,_quantity_change integer,_reason text)
returns integer language plpgsql security definer set search_path=''
as $adjust$
declare v_stock integer;
begin
  if not private.shop_can_manage() then raise exception 'Not authorised'; end if;
  if _quantity_change = 0 or abs(_quantity_change) > 10000 then
    raise exception 'Enter a stock change between -10000 and 10000, excluding zero';
  end if;
  if length(btrim(coalesce(_reason,''))) not between 2 and 500 then
    raise exception 'A reason is required for every stock movement';
  end if;
  perform set_config('app.shop_stock_reason',btrim(_reason),true);
  perform set_config('app.shop_stock_order_id','',true);
  update public.shop_products
    set stock_quantity=stock_quantity+_quantity_change
    where id=_product_id and stock_quantity+_quantity_change>=0
    returning stock_quantity into v_stock;
  if not found then raise exception 'Product not found or stock cannot become negative'; end if;
  return v_stock;
end $adjust$;
revoke all on function public.shop_adjust_stock(uuid,integer,text) from public,anon;
grant execute on function public.shop_adjust_stock(uuid,integer,text) to authenticated;

-- Managers can inspect orders, line items and payment state. Customers and
-- anonymous visitors retain no direct access to these tables.
drop policy if exists shop_orders_manager_read on public.shop_orders;
create policy shop_orders_manager_read on public.shop_orders
  for select to authenticated using (private.shop_can_manage());
drop policy if exists shop_order_items_manager_read on public.shop_order_items;
create policy shop_order_items_manager_read on public.shop_order_items
  for select to authenticated using (private.shop_can_manage());
drop policy if exists shop_payments_manager_read on public.shop_payments;
create policy shop_payments_manager_read on public.shop_payments
  for select to authenticated using (private.shop_can_manage());
grant select on public.shop_orders,public.shop_order_items,public.shop_payments to authenticated;

create or replace function public.shop_mark_fulfilled(_order_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $fulfil$
begin
  if not private.shop_can_manage() then raise exception 'Not authorised'; end if;
  update public.shop_orders set status='fulfilled'
    where id=_order_id and status='paid';
  if not found then raise exception 'Only paid orders can be marked fulfilled'; end if;
  return true;
end $fulfil$;
revoke all on function public.shop_mark_fulfilled(uuid) from public,anon;
grant execute on function public.shop_mark_fulfilled(uuid) to authenticated;

-- Add one unpublished test item only on environments where this migration is
-- deliberately applied. It is not visible or purchasable until a manager publishes it.
do $seed$
declare
  v_product public.shop_products%rowtype;
begin
  select * into v_product
  from public.shop_products
  where name='Test Item – Club Shop'
  order by created_at
  limit 1
  for update;

  if found then
    if v_product.category is distinct from 'Test Items'
       or v_product.description is distinct from 'Clearly labelled KSh 10 test product for controlled checkout and stock testing.'
       or v_product.price_kes is distinct from 10::numeric
       or v_product.stock_quantity is distinct from 2
       or v_product.active is distinct from false then
      raise exception 'A product named Test Item – Club Shop already exists but does not match the approved unpublished test configuration; review it manually before migration';
    end if;
  else
    insert into public.shop_products(name,category,description,price_kes,stock_quantity,active)
    values ('Test Item – Club Shop','Test Items',
      'Clearly labelled KSh 10 test product for controlled checkout and stock testing.',
      10,2,false);
  end if;
end $seed$;


-- Tag only the payment finalizer's physical stock deduction as a sale.
-- Other reductions (damaged/lost stock etc.) remain adjustments.
create or replace function public.shop_finalize_payment(
 _reference text,_amount_minor bigint,_currency text,_provider_payload jsonb
) returns jsonb language plpgsql security definer set search_path=''
as $finalize$
declare
 v_payment public.shop_payments%rowtype;
 v_order public.shop_orders%rowtype;
 v_item record;
 v_reserved integer;
begin
 select * into v_payment from public.shop_payments where reference=_reference for update;
 if not found then raise exception 'Unknown payment reference'; end if;
 if _currency<>'KES' or _amount_minor<>round(v_payment.amount_kes*100)::bigint then raise exception 'Payment amount or currency mismatch'; end if;
 select * into v_order from public.shop_orders where id=v_payment.order_id for update;
 if v_order.status in ('paid','fulfilled','payment_review') then
   return jsonb_build_object('status',v_order.status,'order_number',v_order.order_number,'already_finalized',true);
 end if;

 -- A verified payment for an order with no line items must never be treated
 -- as a completed sale. Preserve the provider evidence and require staff review.
 if not exists (
   select 1 from public.shop_order_items where order_id=v_order.id
 ) then
   update public.shop_payments
     set status='success',provider_payload=_provider_payload,verified_at=now()
     where id=v_payment.id;
   update public.shop_orders set status='payment_review' where id=v_order.id;
   return jsonb_build_object(
     'status','payment_review',
     'order_number',v_order.order_number,
     'reason','Verified payment belongs to an order with no items; manual review required'
   );
 end if;

 for v_item in select product_id,quantity from public.shop_order_items where order_id=v_order.id order by product_id loop
   perform 1 from public.shop_products where id=v_item.product_id for update;
   select coalesce(sum(oi.quantity),0)::integer into v_reserved
   from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
   where oi.product_id=v_item.product_id and o.status='pending_payment'
     and o.reservation_expires_at>now() and o.id<>v_order.id;
   if v_order.status in ('payment_failed','cancelled') then
     update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
     update public.shop_orders set status='payment_review' where id=v_order.id;
     return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Successful payment arrived for a failed or cancelled order; manual review required');
   end if;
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
 for v_item in select product_id,quantity from public.shop_order_items where order_id=v_order.id loop
   update public.shop_products set stock_quantity=stock_quantity-v_item.quantity,updated_at=now()
   where id=v_item.product_id and stock_quantity>=v_item.quantity;
   if not found then raise exception 'Stock changed during payment finalization'; end if;
 end loop;
 perform set_config('app.shop_stock_order_id','',true);
 perform set_config('app.shop_stock_reason','',true);
 update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
 return jsonb_build_object('status','paid','order_number',v_order.order_number,'already_finalized',false);
end $finalize$;
revoke all on function public.shop_finalize_payment(text,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.shop_finalize_payment(text,bigint,text,jsonb) to service_role;

commit;
