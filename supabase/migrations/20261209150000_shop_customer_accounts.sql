alter table public.shop_orders
  add column if not exists customer_id uuid references auth.users(id) on delete set null;

create index if not exists shop_orders_customer_id_created_at_idx
  on public.shop_orders(customer_id, created_at desc)
  where customer_id is not null;

comment on column public.shop_orders.customer_id is
  'Authenticated customer owner. Set only by the shop Edge Function after validating a verified Supabase Auth email.';
