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
 status text not null default 'pending_payment' check(status in ('pending_payment','paid','payment_failed','cancelled','fulfilled')),
 created_at timestamptz not null default now(),
 paid_at timestamptz
);
create table if not exists public.shop_order_items (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.shop_orders(id) on delete cascade,
 product_id uuid not null references public.shop_products(id),
 product_name text not null,
 unit_price_kes numeric(12,2) not null check(unit_price_kes>0),
 quantity integer not null check(quantity between 1 and 50),
 line_total_kes numeric(12,2) not null check(line_total_kes>0)
);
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
as $$
 select coalesce(private.current_club_roles() && array['admin','chairman']::text[],false)
$$;
revoke all on function private.shop_can_manage() from public;
grant execute on function private.shop_can_manage() to authenticated;

alter table public.shop_products enable row level security;
alter table public.shop_orders enable row level security;
alter table public.shop_order_items enable row level security;
alter table public.shop_payments enable row level security;

drop policy if exists shop_products_public_read on public.shop_products;
create policy shop_products_public_read on public.shop_products for select to anon,authenticated using(active or (auth.uid() is not null and private.shop_can_manage()));
drop policy if exists shop_products_manager_insert on public.shop_products;
create policy shop_products_manager_insert on public.shop_products for insert to authenticated with check(private.shop_can_manage() and created_by=auth.uid());
drop policy if exists shop_products_manager_update on public.shop_products;
create policy shop_products_manager_update on public.shop_products for update to authenticated using(private.shop_can_manage()) with check(private.shop_can_manage());
drop policy if exists shop_products_manager_delete on public.shop_products;
create policy shop_products_manager_delete on public.shop_products for delete to authenticated using(private.shop_can_manage());

revoke all on public.shop_orders,public.shop_order_items,public.shop_payments from anon,authenticated;
grant select on public.shop_products to anon,authenticated;
grant insert,update,delete on public.shop_products to authenticated;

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
begin
 if jsonb_typeof(_items)<>'array' or jsonb_array_length(_items)<1 or jsonb_array_length(_items)>20 then raise exception 'Invalid basket'; end if;
 if length(btrim(coalesce(_customer_name,''))) not between 2 and 160
 or length(btrim(coalesce(_customer_email,''))) not between 5 and 254
 or _customer_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$'
 or length(btrim(coalesce(_customer_phone,''))) not between 7 and 32 then raise exception 'Valid customer name, email and phone are required'; end if;
 if _fulfillment not in ('pickup','delivery') then raise exception 'Invalid fulfillment method'; end if;
 if _fulfillment='delivery' and length(btrim(coalesce(_delivery_details,'')))<5 then raise exception 'Delivery details are required'; end if;
 for v_item in select value from jsonb_array_elements(_items) loop
   if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$' then raise exception 'Invalid product'; end if;
   v_qty:=(v_item->>'quantity')::integer;
   if v_qty<1 or v_qty>50 then raise exception 'Invalid quantity'; end if;
   select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid and active for update;
   if not found or v_product.stock_quantity<v_qty then raise exception 'A selected item is unavailable or has insufficient stock'; end if;
   v_total:=v_total+v_product.price_kes*v_qty;
   v_count:=v_count+1;
 end loop;
 if v_count<>jsonb_array_length(_items) then raise exception 'Invalid basket'; end if;
 insert into public.shop_orders(customer_name,customer_email,customer_phone,fulfillment,delivery_details,amount_kes)
 values(btrim(_customer_name),lower(btrim(_customer_email)),btrim(_customer_phone),_fulfillment,coalesce(_delivery_details,''),v_total) returning * into v_order;
 for v_item in select value from jsonb_array_elements(_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.shop_products where id=(v_item->>'product_id')::uuid for update;
   if not v_product.active or v_product.stock_quantity<v_qty then raise exception 'Stock changed; please refresh your basket'; end if;
   update public.shop_products set stock_quantity=stock_quantity-v_qty,updated_at=now() where id=v_product.id;
   insert into public.shop_order_items(order_id,product_id,product_name,unit_price_kes,quantity,line_total_kes)
   values(v_order.id,v_product.id,v_product.name,v_product.price_kes,v_qty,v_product.price_kes*v_qty);
 end loop;
 return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'amount_kes',v_order.amount_kes,'currency','KES');
end $$;
revoke all on function public.shop_create_order(jsonb,text,text,text,text,text) from public;
grant execute on function public.shop_create_order(jsonb,text,text,text,text,text) to anon,authenticated;

commit;
