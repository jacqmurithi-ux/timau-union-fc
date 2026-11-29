begin;

create table if not exists public.shop_products (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(btrim(name)) between 2 and 160),
 description text not null default '' check (length(description)<=3000),
 image_url text,
 price_kes numeric(12,2) not null check (price_kes>0),
 stock_quantity integer not null default 0 check (stock_quantity>=0),
 active boolean not null default false,
 created_by uuid references auth.users(id),
 updated_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists shop_products_public_idx on public.shop_products(active,created_at desc);
create index if not exists shop_products_created_by_idx on public.shop_products(created_by) where created_by is not null;
create index if not exists shop_products_updated_by_idx on public.shop_products(updated_by) where updated_by is not null;

create table if not exists public.shop_orders (
 id uuid primary key default gen_random_uuid(),
 order_number text not null unique default ('TUF-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
 customer_name text not null check(length(btrim(customer_name)) between 2 and 160),
 customer_email text not null check(length(btrim(customer_email)) between 5 and 254),
 customer_phone text not null check(length(btrim(customer_phone)) between 7 and 32),
 fulfillment text not null check(fulfillment in ('pickup','delivery')),
 delivery_details text not null default '' check(length(delivery_details)<=1000),
 currency text not null default 'KES' check(currency='KES'),
 amount_kes numeric(12,2) not null check(amount_kes>0),
 status text not null default 'pending_payment' check(status in ('pending_payment','paid','payment_review','payment_failed','expired','cancelled','fulfilled')),
 reservation_expires_at timestamptz not null default (now()+interval '20 minutes'),
 created_at timestamptz not null default now(),
 paid_at timestamptz
);
alter table public.shop_orders add column if not exists reservation_expires_at timestamptz not null default (now()+interval '20 minutes');
create index if not exists shop_orders_reservation_lookup_idx on public.shop_orders(status,reservation_expires_at);
create index if not exists shop_orders_email_reservation_idx on public.shop_orders(customer_email,status,reservation_expires_at);

create table if not exists public.shop_order_items (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.shop_orders(id) on delete cascade,
 product_id uuid not null references public.shop_products(id),
 product_name text not null,
 unit_price_kes numeric(12,2) not null check(unit_price_kes>0),
 quantity integer not null check(quantity between 1 and 50),
 line_total_kes numeric(12,2) not null check(line_total_kes>0)
);
create index if not exists shop_order_items_order_id_idx on public.shop_order_items(order_id);
create index if not exists shop_order_items_product_id_idx on public.shop_order_items(product_id);
create table if not exists public.shop_payments (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references public.shop_orders(id) on delete cascade,
 provider text not null default 'paystack' check(provider='paystack'),
 reference text not null unique,
 amount_kes numeric(12,2) not null check(amount_kes>0),
 status text not null default 'initialized' check(status in ('initialized','success','failed')),
 provider_payload jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 verified_at timestamptz
);

create or replace function private.shop_can_manage()
returns boolean language sql stable security definer set search_path=''
as $$ select coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false) $$;
revoke all on function private.shop_can_manage() from public;
grant execute on function private.shop_can_manage() to authenticated;

grant usage on schema private to authenticated;
drop function if exists public.shop_manager_access();

alter table public.shop_products enable row level security;
alter table public.shop_orders enable row level security;
alter table public.shop_order_items enable row level security;
alter table public.shop_payments enable row level security;

drop policy if exists shop_products_public_read on public.shop_products;
create policy shop_products_public_read on public.shop_products for select to anon,authenticated using(active);
drop policy if exists shop_products_manager_read on public.shop_products;
create policy shop_products_manager_read on public.shop_products for select to authenticated using(private.shop_can_manage());
drop policy if exists shop_products_manager_insert on public.shop_products;
create policy shop_products_manager_insert on public.shop_products for insert to authenticated with check(public.shop_manager_access() and created_by=auth.uid());
drop policy if exists shop_products_manager_update on public.shop_products;
create policy shop_products_manager_update on public.shop_products for update to authenticated using(public.shop_manager_access()) with check(public.shop_manager_access());
drop policy if exists shop_products_manager_delete on public.shop_products;
create policy shop_products_manager_delete on public.shop_products for delete to authenticated using(public.shop_manager_access());

revoke all on public.shop_orders,public.shop_order_items,public.shop_payments from anon,authenticated;
grant select on public.shop_products to anon,authenticated;
grant insert,update,delete on public.shop_products to authenticated;

create table if not exists private.shop_checkout_rate_limits (
 ip_hash text primary key check(length(ip_hash)=64),
 window_started_at timestamptz not null,
 request_count integer not null check(request_count between 1 and 1000)
);
revoke all on private.shop_checkout_rate_limits from public,anon,authenticated;
grant usage on schema private to service_role;
create or replace function private.shop_checkout_rate_limit(_ip_hash text)
returns boolean language plpgsql security definer set search_path=''
as $
declare v_allowed boolean;
begin
 if _ip_hash !~ '^[a-f0-9]{64}
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_reserved integer;
begin
 select coalesce(sum(oi.quantity),0)::integer into v_reserved
 from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
 where oi.product_id=new.id and o.status='pending_payment' and o.reservation_expires_at>now();
 if new.stock_quantity<v_reserved then
   raise exception 'Stock cannot be reduced below the quantity reserved by pending checkouts';
 end if;
 return new;
end $$;
revoke all on function private.shop_guard_reserved_stock() from public;
drop trigger if exists shop_products_reserved_stock_guard on public.shop_products;
create trigger shop_products_reserved_stock_guard before update of stock_quantity on public.shop_products
for each row execute function private.shop_guard_reserved_stock();

create or replace function public.shop_expire_orders()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 update public.shop_orders set status='expired'
 where status='pending_payment' and reservation_expires_at<=now();
 get diagnostics v_count=row_count;
 return v_count;
end $$;
revoke all on function public.shop_expire_orders() from public,anon,authenticated;
grant execute on function public.shop_expire_orders() to service_role;

create or replace function public.shop_create_order(
 _items jsonb,_customer_name text,_customer_email text,_customer_phone text,
 _fulfillment text,_delivery_details text default ''
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_order public.shop_orders%rowtype;
 v_item jsonb;
 v_product public.shop_products%rowtype;
 v_qty integer;
 v_total numeric(12,2):=0;
 v_count integer:=0;
 v_product_id uuid;
 v_available integer;
begin
 if jsonb_typeof(_items)<>'array' or jsonb_array_length(_items)<1 or jsonb_array_length(_items)>20 then raise exception 'Invalid basket'; end if;
 if length(btrim(coalesce(_customer_name,''))) not between 2 and 160
 or length(btrim(coalesce(_customer_email,''))) not between 5 and 254
 or _customer_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$'
 or length(btrim(coalesce(_customer_phone,''))) not between 7 and 32 then raise exception 'Valid customer name, email and phone are required'; end if;
 if _fulfillment not in ('pickup','delivery') then raise exception 'Invalid fulfillment method'; end if;
 if _fulfillment='delivery' and length(btrim(coalesce(_delivery_details,'')))<5 then raise exception 'Delivery details are required'; end if;
 if (select count(*) from public.shop_orders
     where customer_email=lower(btrim(_customer_email))
       and status='pending_payment' and reservation_expires_at>now())>=3 then
   raise exception 'Too many active checkout reservations for this email; please complete or wait for an existing checkout to expire';
 end if;
 if exists(select 1 from jsonb_array_elements(_items) a group by a.value->>'product_id' having count(*)>1) then raise exception 'Duplicate basket item'; end if;
 for v_item in select value from jsonb_array_elements(_items) order by value->>'product_id' loop
   if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid product'; end if;
   v_product_id:=(v_item->>'product_id')::uuid;
   v_qty:=(v_item->>'quantity')::integer;
   if v_qty<1 or v_qty>50 then raise exception 'Invalid quantity'; end if;
   select * into v_product from public.shop_products where id=v_product_id and active for update;
   if not found then raise exception 'A selected item is unavailable'; end if;
   select coalesce(sum(oi.quantity),0)::integer into v_available
   from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
   where oi.product_id=v_product_id and o.status='pending_payment' and o.reservation_expires_at>now();
   if v_product.stock_quantity-v_available<v_qty then raise exception 'A selected item is unavailable or has insufficient stock'; end if;
   v_total:=v_total+v_product.price_kes*v_qty;
   v_count:=v_count+1;
 end loop;
 insert into public.shop_orders(customer_name,customer_email,customer_phone,fulfillment,delivery_details,amount_kes,reservation_expires_at)
 values(btrim(_customer_name),lower(btrim(_customer_email)),btrim(_customer_phone),_fulfillment,coalesce(_delivery_details,''),v_total,now()+interval '20 minutes') returning * into v_order;
 for v_item in select value from jsonb_array_elements(_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid;
   insert into public.shop_order_items(order_id,product_id,product_name,unit_price_kes,quantity,line_total_kes)
   values(v_order.id,v_product.id,v_product.name,v_product.price_kes,v_qty,v_product.price_kes*v_qty);
 end loop;
 return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'amount_kes',v_order.amount_kes,'currency','KES','reservation_expires_at',v_order.reservation_expires_at);
end $$;
revoke all on function public.shop_create_order(jsonb,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.shop_create_order(jsonb,text,text,text,text,text) to service_role;

create or replace function public.shop_finalize_payment(
 _reference text,_amount_minor bigint,_currency text,_provider_payload jsonb
) returns jsonb language plpgsql security definer set search_path=''
as $$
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
 for v_item in select product_id,quantity from public.shop_order_items where order_id=v_order.id loop
   update public.shop_products set stock_quantity=stock_quantity-v_item.quantity,updated_at=now()
   where id=v_item.product_id and stock_quantity>=v_item.quantity;
   if not found then raise exception 'Stock changed during payment finalization'; end if;
 end loop;
 update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
 return jsonb_build_object('status','paid','order_number',v_order.order_number,'already_finalized',false);
end $$;
revoke all on function public.shop_finalize_payment(text,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.shop_finalize_payment(text,bigint,text,jsonb) to service_role;

do $
begin
 if exists(select 1 from pg_available_extensions where name='pg_cron') then
   execute 'create extension if not exists pg_cron with schema pg_catalog';
   if to_regclass('cron.job') is not null then
     execute 'select cron.schedule(''club-shop-expire-orders'',''* * * * *'',''select public.shop_expire_orders();'')';
   end if;
 end if;
end $;

commit;
 then return false; end if;
 insert into private.shop_checkout_rate_limits(ip_hash,window_started_at,request_count)
 values(_ip_hash,now(),1)
 on conflict(ip_hash) do update set
   request_count=case when private.shop_checkout_rate_limits.window_started_at<=now()-interval '10 minutes'
     then 1 else private.shop_checkout_rate_limits.request_count+1 end,
   window_started_at=case when private.shop_checkout_rate_limits.window_started_at<=now()-interval '10 minutes'
     then now() else private.shop_checkout_rate_limits.window_started_at end
 returning request_count<=12 into v_allowed;
 delete from private.shop_checkout_rate_limits where window_started_at<now()-interval '1 day';
 return coalesce(v_allowed,false);
end $;
revoke all on function private.shop_checkout_rate_limit(text) from public,anon,authenticated;
grant execute on function private.shop_checkout_rate_limit(text) to service_role;

create or replace function private.shop_guard_reserved_stock()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_reserved integer;
begin
 select coalesce(sum(oi.quantity),0)::integer into v_reserved
 from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
 where oi.product_id=new.id and o.status='pending_payment' and o.reservation_expires_at>now();
 if new.stock_quantity<v_reserved then
   raise exception 'Stock cannot be reduced below the quantity reserved by pending checkouts';
 end if;
 return new;
end $$;
revoke all on function private.shop_guard_reserved_stock() from public;
drop trigger if exists shop_products_reserved_stock_guard on public.shop_products;
create trigger shop_products_reserved_stock_guard before update of stock_quantity on public.shop_products
for each row execute function private.shop_guard_reserved_stock();

create or replace function public.shop_expire_orders()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 update public.shop_orders set status='expired'
 where status='pending_payment' and reservation_expires_at<=now();
 get diagnostics v_count=row_count;
 return v_count;
end $$;
revoke all on function public.shop_expire_orders() from public,anon,authenticated;
grant execute on function public.shop_expire_orders() to service_role;

create or replace function public.shop_create_order(
 _items jsonb,_customer_name text,_customer_email text,_customer_phone text,
 _fulfillment text,_delivery_details text default ''
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_order public.shop_orders%rowtype;
 v_item jsonb;
 v_product public.shop_products%rowtype;
 v_qty integer;
 v_total numeric(12,2):=0;
 v_count integer:=0;
 v_product_id uuid;
 v_available integer;
begin
 if jsonb_typeof(_items)<>'array' or jsonb_array_length(_items)<1 or jsonb_array_length(_items)>20 then raise exception 'Invalid basket'; end if;
 if length(btrim(coalesce(_customer_name,''))) not between 2 and 160
 or length(btrim(coalesce(_customer_email,''))) not between 5 and 254
 or _customer_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$'
 or length(btrim(coalesce(_customer_phone,''))) not between 7 and 32 then raise exception 'Valid customer name, email and phone are required'; end if;
 if _fulfillment not in ('pickup','delivery') then raise exception 'Invalid fulfillment method'; end if;
 if _fulfillment='delivery' and length(btrim(coalesce(_delivery_details,'')))<5 then raise exception 'Delivery details are required'; end if;
 if (select count(*) from public.shop_orders
     where customer_email=lower(btrim(_customer_email))
       and status='pending_payment' and reservation_expires_at>now())>=3 then
   raise exception 'Too many active checkout reservations for this email; please complete or wait for an existing checkout to expire';
 end if;
 if exists(select 1 from jsonb_array_elements(_items) a group by a.value->>'product_id' having count(*)>1) then raise exception 'Duplicate basket item'; end if;
 for v_item in select value from jsonb_array_elements(_items) order by value->>'product_id' loop
   if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid product'; end if;
   v_product_id:=(v_item->>'product_id')::uuid;
   v_qty:=(v_item->>'quantity')::integer;
   if v_qty<1 or v_qty>50 then raise exception 'Invalid quantity'; end if;
   select * into v_product from public.shop_products where id=v_product_id and active for update;
   if not found then raise exception 'A selected item is unavailable'; end if;
   select coalesce(sum(oi.quantity),0)::integer into v_available
   from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
   where oi.product_id=v_product_id and o.status='pending_payment' and o.reservation_expires_at>now();
   if v_product.stock_quantity-v_available<v_qty then raise exception 'A selected item is unavailable or has insufficient stock'; end if;
   v_total:=v_total+v_product.price_kes*v_qty;
   v_count:=v_count+1;
 end loop;
 insert into public.shop_orders(customer_name,customer_email,customer_phone,fulfillment,delivery_details,amount_kes,reservation_expires_at)
 values(btrim(_customer_name),lower(btrim(_customer_email)),btrim(_customer_phone),_fulfillment,coalesce(_delivery_details,''),v_total,now()+interval '20 minutes') returning * into v_order;
 for v_item in select value from jsonb_array_elements(_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid;
   insert into public.shop_order_items(order_id,product_id,product_name,unit_price_kes,quantity,line_total_kes)
   values(v_order.id,v_product.id,v_product.name,v_product.price_kes,v_qty,v_product.price_kes*v_qty);
 end loop;
 return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'amount_kes',v_order.amount_kes,'currency','KES','reservation_expires_at',v_order.reservation_expires_at);
end $$;
revoke all on function public.shop_create_order(jsonb,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.shop_create_order(jsonb,text,text,text,text,text) to service_role;

create or replace function public.shop_finalize_payment(
 _reference text,_amount_minor bigint,_currency text,_provider_payload jsonb
) returns jsonb language plpgsql security definer set search_path=''
as $$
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
 for v_item in select product_id,quantity from public.shop_order_items where order_id=v_order.id order by product_id loop
   perform 1 from public.shop_products where id=v_item.product_id for update;
   select coalesce(sum(oi.quantity),0)::integer into v_reserved
   from public.shop_order_items oi join public.shop_orders o on o.id=oi.order_id
   where oi.product_id=v_item.product_id and o.status='pending_payment'
     and o.reservation_expires_at>now() and o.id<>v_order.id;
   if v_order.reservation_expires_at<=now() or v_order.status<>'pending_payment' then
     if (select stock_quantity from public.shop_products where id=v_item.product_id)-v_reserved<v_item.quantity then
       update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
       update public.shop_orders set status='payment_review' where id=v_order.id;
       return jsonb_build_object('status','payment_review','order_number',v_order.order_number,'reason','Payment received after reservation expiry; stock requires manual review');
     end if;
   end if;
 end loop;
 update public.shop_orders set status='paid',paid_at=now() where id=v_order.id;
 for v_item in select product_id,quantity from public.shop_order_items where order_id=v_order.id loop
   update public.shop_products set stock_quantity=stock_quantity-v_item.quantity,updated_at=now()
   where id=v_item.product_id and stock_quantity>=v_item.quantity;
   if not found then raise exception 'Stock changed during payment finalization'; end if;
 end loop;
 update public.shop_payments set status='success',provider_payload=_provider_payload,verified_at=now() where id=v_payment.id;
 return jsonb_build_object('status','paid','order_number',v_order.order_number,'already_finalized',false);
end $$;
revoke all on function public.shop_finalize_payment(text,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.shop_finalize_payment(text,bigint,text,jsonb) to service_role;

commit;
