begin;
-- Additive KREATIVE POD foundation. Existing shop, Auth, Paystack and donations remain untouched.
create table if not exists public.marketplace_creators (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null unique references auth.users(id) on delete restrict,
 display_name text not null check(length(btrim(display_name)) between 2 and 100),
 store_slug text not null unique check(store_slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
 bio text not null default '' check(length(bio)<=1200),
 avatar_url text,
 status text not null default 'pending' check(status in ('pending','approved','suspended','rejected')),
 approved_at timestamptz, approved_by uuid references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check((status='approved' and approved_at is not null and approved_by is not null) or (status<>'approved' and approved_at is null and approved_by is null))
);
create index if not exists marketplace_creators_status_idx on public.marketplace_creators(status,created_at desc);
alter table public.shop_products add column if not exists creator_id uuid references public.marketplace_creators(id) on delete restrict;
create index if not exists shop_products_creator_active_idx on public.shop_products(creator_id,active,created_at desc);
alter table public.shop_orders add column if not exists attributed_creator_id uuid references public.marketplace_creators(id) on delete restrict, add column if not exists creator_referral_code text;
create index if not exists shop_orders_creator_attribution_idx on public.shop_orders(attributed_creator_id,created_at desc) where attributed_creator_id is not null;
create table if not exists public.marketplace_referral_codes (
 id uuid primary key default gen_random_uuid(), creator_id uuid not null references public.marketplace_creators(id) on delete restrict,
 code text not null unique check(code ~ '^[A-Z0-9]{6,16}$'), active boolean not null default true, created_at timestamptz not null default now(), unique(creator_id,code)
);
create index if not exists marketplace_referral_codes_creator_idx on public.marketplace_referral_codes(creator_id,active);
create table if not exists public.marketplace_creator_ledger (
 id uuid primary key default gen_random_uuid(), creator_id uuid not null references public.marketplace_creators(id) on delete restrict,
 order_id uuid not null references public.shop_orders(id) on delete restrict, order_item_id uuid not null references public.shop_order_items(id) on delete restrict,
 gross_amount_kes numeric(12,2) not null check(gross_amount_kes>=0), commission_rate numeric(6,5) not null check(commission_rate between 0 and 1),
 commission_amount_kes numeric(12,2) not null check(commission_amount_kes>=0), status text not null default 'pending' check(status in ('pending','approved','paid','reversed')),
 created_at timestamptz not null default now(), unique(order_item_id)
);
create index if not exists marketplace_creator_ledger_creator_idx on public.marketplace_creator_ledger(creator_id,status,created_at desc);
create table if not exists public.marketplace_payouts (
 id uuid primary key default gen_random_uuid(), creator_id uuid not null references public.marketplace_creators(id) on delete restrict,
 amount_kes numeric(12,2) not null check(amount_kes>0), currency text not null default 'KES' check(currency='KES'),
 status text not null default 'requested' check(status in ('requested','approved','processing','paid','rejected')),
 payout_reference text unique, requested_at timestamptz not null default now(), reviewed_at timestamptz, reviewed_by uuid references auth.users(id),
 paid_at timestamptz, notes text not null default '' check(length(notes)<=1000)
);
create index if not exists marketplace_payouts_creator_idx on public.marketplace_payouts(creator_id,requested_at desc);
create table if not exists public.marketplace_product_reviews (
 id uuid primary key default gen_random_uuid(), product_id uuid not null references public.shop_products(id) on delete restrict,
 order_id uuid not null references public.shop_orders(id) on delete restrict, customer_id uuid references auth.users(id) on delete set null,
 rating integer not null check(rating between 1 and 5), review_text text not null default '' check(length(review_text)<=2000),
 status text not null default 'pending' check(status in ('pending','published','rejected')), created_at timestamptz not null default now(), unique(product_id,order_id)
);
create or replace function private.marketplace_guard_creator_profile()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if tg_op='INSERT' then
  if new.user_id is distinct from auth.uid() then raise exception 'Creator profile must belong to the signed-in user'; end if;
  new.status:='pending'; new.approved_at:=null; new.approved_by:=null;
 else
  if new.user_id is distinct from old.user_id then raise exception 'Creator account identity is immutable'; end if;
  if (new.status,new.approved_at,new.approved_by) is distinct from (old.status,old.approved_at,old.approved_by)
   and not coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false)
  then raise exception 'Only authorised administrators can change creator approval'; end if;
 end if;
 new.updated_at:=clock_timestamp(); return new;
end $$;
revoke all on function private.marketplace_guard_creator_profile() from public,anon,authenticated;
drop trigger if exists marketplace_creator_profile_guard on public.marketplace_creators;
create trigger marketplace_creator_profile_guard before insert or update on public.marketplace_creators for each row execute function private.marketplace_guard_creator_profile();
alter table public.marketplace_creators enable row level security;
alter table public.marketplace_referral_codes enable row level security;
alter table public.marketplace_creator_ledger enable row level security;
alter table public.marketplace_payouts enable row level security;
alter table public.marketplace_product_reviews enable row level security;
drop policy if exists marketplace_creator_public_read on public.marketplace_creators;
create policy marketplace_creator_public_read on public.marketplace_creators for select to anon,authenticated using(status='approved');
drop policy if exists marketplace_creator_self_read on public.marketplace_creators;
create policy marketplace_creator_self_read on public.marketplace_creators for select to authenticated using(user_id=auth.uid());
drop policy if exists marketplace_creator_admin_read on public.marketplace_creators;
create policy marketplace_creator_admin_read on public.marketplace_creators for select to authenticated using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));
drop policy if exists marketplace_creator_self_insert on public.marketplace_creators;
create policy marketplace_creator_self_insert on public.marketplace_creators for insert to authenticated with check(user_id=auth.uid() and status='pending');
drop policy if exists marketplace_creator_self_update on public.marketplace_creators;
create policy marketplace_creator_self_update on public.marketplace_creators for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists marketplace_referral_public_read on public.marketplace_referral_codes;
create policy marketplace_referral_public_read on public.marketplace_referral_codes for select to anon,authenticated using(active and exists(select 1 from public.marketplace_creators c where c.id=creator_id and c.status='approved'));
drop policy if exists marketplace_referral_owner_read on public.marketplace_referral_codes;
create policy marketplace_referral_owner_read on public.marketplace_referral_codes for select to authenticated using(exists(select 1 from public.marketplace_creators c where c.id=creator_id and c.user_id=auth.uid()));
drop policy if exists marketplace_referral_admin_manage on public.marketplace_referral_codes;
create policy marketplace_referral_admin_manage on public.marketplace_referral_codes for all to authenticated using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false)) with check(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));
drop policy if exists marketplace_ledger_owner_read on public.marketplace_creator_ledger;
create policy marketplace_ledger_owner_read on public.marketplace_creator_ledger for select to authenticated using(exists(select 1 from public.marketplace_creators c where c.id=creator_id and c.user_id=auth.uid()));
drop policy if exists marketplace_ledger_admin_read on public.marketplace_creator_ledger;
create policy marketplace_ledger_admin_read on public.marketplace_creator_ledger for select to authenticated using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));
drop policy if exists marketplace_payout_owner_read on public.marketplace_payouts;
create policy marketplace_payout_owner_read on public.marketplace_payouts for select to authenticated using(exists(select 1 from public.marketplace_creators c where c.id=creator_id and c.user_id=auth.uid()));
drop policy if exists marketplace_payout_admin_manage on public.marketplace_payouts;
create policy marketplace_payout_admin_manage on public.marketplace_payouts for all to authenticated using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false)) with check(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));
drop policy if exists marketplace_reviews_public_read on public.marketplace_product_reviews;
create policy marketplace_reviews_public_read on public.marketplace_product_reviews for select to anon,authenticated using(status='published');
drop policy if exists marketplace_reviews_customer_read on public.marketplace_product_reviews;
create policy marketplace_reviews_customer_read on public.marketplace_product_reviews for select to authenticated using(customer_id=auth.uid());
drop policy if exists marketplace_creator_product_read on public.shop_products;
create policy marketplace_creator_product_read on public.shop_products for select to authenticated using(creator_id is not null and exists(select 1 from public.marketplace_creators c where c.id=creator_id and c.user_id=auth.uid() and c.status='approved'));
drop policy if exists marketplace_creator_product_insert on public.shop_products;
create policy marketplace_creator_product_insert on public.shop_products for insert to authenticated with check(created_by=auth.uid() and creator_id is not null and exists(select 1 from public.marketplace_creators c where c.id=creator_id and c.user_id=auth.uid() and c.status='approved'));
drop policy if exists marketplace_creator_product_update on public.shop_products;
create policy marketplace_creator_product_update on public.shop_products for update to authenticated using(creator_id is not null and exists(select 1 from public.marketplace_creators c where c.id=creator_id and c.user_id=auth.uid() and c.status='approved')) with check(creator_id is not null and exists(select 1 from public.marketplace_creators c where c.id=creator_id and c.user_id=auth.uid() and c.status='approved'));
-- Trusted checkout function only: no browser may choose an arbitrary creator attribution.
create or replace function public.marketplace_attach_order_attribution(_order_id uuid,_code text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_creator uuid;
begin
 select r.creator_id into v_creator from public.marketplace_referral_codes r join public.marketplace_creators c on c.id=r.creator_id
 where r.code=upper(btrim(_code)) and r.active and c.status='approved';
 if v_creator is null then return false; end if;
 update public.shop_orders set attributed_creator_id=v_creator,creator_referral_code=upper(btrim(_code))
 where id=_order_id and attributed_creator_id is null;
 return found;
end $$;
revoke all on function public.marketplace_attach_order_attribution(uuid,text) from public,anon,authenticated;
grant execute on function public.marketplace_attach_order_attribution(uuid,text) to service_role;
grant select on public.marketplace_creators,public.marketplace_referral_codes,public.marketplace_product_reviews to anon,authenticated;
grant select on public.marketplace_creator_ledger,public.marketplace_payouts to authenticated;
grant insert,update on public.marketplace_creators to authenticated;
grant insert,update,delete on public.marketplace_referral_codes to authenticated;
grant all on public.marketplace_creator_ledger,public.marketplace_payouts,public.marketplace_product_reviews to service_role;
revoke all on public.marketplace_creator_ledger,public.marketplace_payouts from anon,authenticated;
grant select on public.marketplace_creator_ledger,public.marketplace_payouts to authenticated;
notify pgrst,'reload schema';
commit;
