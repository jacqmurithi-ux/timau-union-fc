begin;

-- Creator share is a commercial setting, not a hard-coded assumption.
-- An administrator must configure it before a creator-owned product can be sold.
create table if not exists public.marketplace_settings (
  singleton boolean primary key default true check(singleton),
  creator_share_rate numeric(6,5) check(creator_share_rate between 0 and 1),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
insert into public.marketplace_settings(singleton,creator_share_rate)
values(true,null) on conflict(singleton) do nothing;
alter table public.marketplace_settings enable row level security;
drop policy if exists marketplace_settings_admin_read on public.marketplace_settings;
create policy marketplace_settings_admin_read on public.marketplace_settings
for select to authenticated using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));
drop policy if exists marketplace_settings_admin_update on public.marketplace_settings;
create policy marketplace_settings_admin_update on public.marketplace_settings
for update to authenticated using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false))
with check(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));
revoke all on public.marketplace_settings from public,anon,authenticated;
grant select,update on public.marketplace_settings to authenticated;
grant select,update on public.marketplace_settings to service_role;

create or replace function private.marketplace_issue_referral_code()
returns trigger language plpgsql security definer set search_path=''
as $
declare v_code text;
begin
 if new.status='approved' and (tg_op='INSERT' or old.status is distinct from 'approved') then
   loop
     v_code:=upper(substr(encode(gen_random_bytes(8),'hex'),1,12));
     insert into public.marketplace_referral_codes(creator_id,code,active)
     values(new.id,v_code,true) on conflict(code) do nothing;
     exit when found;
   end loop;
 end if;
 return new;
end $;
revoke all on function private.marketplace_issue_referral_code() from public,anon,authenticated;
drop trigger if exists marketplace_issue_referral_code on public.marketplace_creators;
create trigger marketplace_issue_referral_code after insert or update of status on public.marketplace_creators
for each row execute function private.marketplace_issue_referral_code();

create or replace function public.marketplace_set_creator_share_rate(_rate numeric)
returns boolean language plpgsql security definer set search_path=''
as $
begin
 if not coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false) then
   raise exception 'Not authorised to configure creator earnings';
 end if;
 if _rate is null or _rate<0 or _rate>1 then raise exception 'Creator share rate must be between 0 and 1'; end if;
 update public.marketplace_settings set creator_share_rate=_rate,updated_at=now(),updated_by=auth.uid() where singleton=true;
 return found;
end $;
revoke all on function public.marketplace_set_creator_share_rate(numeric) from public,anon;
grant execute on function public.marketplace_set_creator_share_rate(numeric) to authenticated;

-- Snapshot ownership and the configured creator share onto each order line.
-- Later product ownership or rate changes cannot rewrite historical earnings.
alter table public.shop_order_items
 add column if not exists creator_id uuid references public.marketplace_creators(id) on delete restrict,
 add column if not exists creator_share_rate numeric(6,5) check(creator_share_rate between 0 and 1);

create or replace function private.marketplace_snapshot_order_item()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_creator uuid; v_rate numeric(6,5);
begin
 select p.creator_id into v_creator from public.shop_products p where p.id=new.product_id;
 if v_creator is not null then
   select creator_share_rate into v_rate from public.marketplace_settings where singleton=true;
   if v_rate is null then raise exception 'Marketplace creator share rate has not been configured'; end if;
   if not exists(select 1 from public.marketplace_creators c where c.id=v_creator and c.status='approved') then
     raise exception 'This creator is not approved to sell products';
   end if;
   new.creator_id:=v_creator;
   new.creator_share_rate:=v_rate;
 else
   new.creator_id:=null;
   new.creator_share_rate:=null;
 end if;
 return new;
end $$;
revoke all on function private.marketplace_snapshot_order_item() from public,anon,authenticated;
drop trigger if exists marketplace_snapshot_order_item on public.shop_order_items;
create trigger marketplace_snapshot_order_item before insert on public.shop_order_items
for each row execute function private.marketplace_snapshot_order_item();

-- Attribute only if this order actually contains at least one product belonging
-- to the referred creator. The customer cannot submit a creator UUID directly.
create or replace function public.marketplace_attach_order_attribution(_order_id uuid,_code text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_creator uuid;
begin
 select r.creator_id into v_creator
 from public.marketplace_referral_codes r
 join public.marketplace_creators c on c.id=r.creator_id
 where r.code=upper(btrim(_code)) and r.active and c.status='approved';
 if v_creator is null then return false; end if;
 if not exists(select 1 from public.shop_order_items oi where oi.order_id=_order_id and oi.creator_id=v_creator) then
   return false;
 end if;
 update public.shop_orders set attributed_creator_id=v_creator,creator_referral_code=upper(btrim(_code))
 where id=_order_id and attributed_creator_id is null;
 return found;
end $$;
revoke all on function public.marketplace_attach_order_attribution(uuid,text) from public,anon,authenticated;
grant execute on function public.marketplace_attach_order_attribution(uuid,text) to service_role;

-- Create creator earnings only after a successful, verified payment has finalized
-- the order. Unique order_item_id plus ON CONFLICT makes webhook retries safe.
create or replace function public.marketplace_finalize_creator_earnings(_reference text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_order public.shop_orders%rowtype; v_payment public.shop_payments%rowtype;
        v_count integer:=0; v_total numeric(12,2):=0;
begin
 select * into v_payment from public.shop_payments where reference=_reference and status='success' and verified_at is not null;
 if not found then raise exception 'Verified successful payment not found'; end if;
 select * into v_order from public.shop_orders where id=v_payment.order_id;
 if not found or v_order.status not in ('paid','fulfilled') then
   raise exception 'Creator earnings require a paid or fulfilled order';
 end if;
 insert into public.marketplace_creator_ledger
   (creator_id,order_id,order_item_id,gross_amount_kes,commission_rate,commission_amount_kes,status)
 select oi.creator_id,oi.order_id,oi.id,oi.line_total_kes,oi.creator_share_rate,
        round(oi.line_total_kes*oi.creator_share_rate,2),'pending'
 from public.shop_order_items oi
 where oi.order_id=v_order.id and oi.creator_id is not null and oi.creator_share_rate is not null
 on conflict(order_item_id) do nothing;
 get diagnostics v_count = row_count;
 select coalesce(sum(commission_amount_kes),0) into v_total
 from public.marketplace_creator_ledger where order_id=v_order.id;
 return jsonb_build_object('order_id',v_order.id,'earnings_rows_inserted',v_count,'creator_earnings_kes',v_total,'idempotent',v_count=0);
end $$;
revoke all on function public.marketplace_finalize_creator_earnings(text) from public,anon,authenticated;
grant execute on function public.marketplace_finalize_creator_earnings(text) to service_role;

notify pgrst,'reload schema';
commit;
