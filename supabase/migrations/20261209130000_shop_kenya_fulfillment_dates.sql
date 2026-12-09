begin;

alter table public.shop_orders
  add column if not exists estimated_ready_date date,
  add column if not exists estimated_dispatch_date date,
  add column if not exists estimated_delivery_from date,
  add column if not exists estimated_delivery_to date;

create table if not exists public.shop_kenya_public_holidays (
  holiday_date date primary key,
  holiday_name text not null,
  gazette_reference text,
  created_at timestamptz not null default now()
);
alter table public.shop_kenya_public_holidays enable row level security;
revoke all on public.shop_kenya_public_holidays from public, anon, authenticated;

insert into public.shop_kenya_public_holidays(holiday_date,holiday_name,gazette_reference) values
 ('2026-12-12','Jamhuri Day','Public Holidays Act'),
 ('2026-12-25','Christmas Day','Public Holidays Act'),
 ('2026-12-26','Boxing Day','Public Holidays Act'),
 ('2027-01-01','New Year’s Day','Public Holidays Act'),
 ('2027-03-26','Good Friday','Easter calendar'),
 ('2027-03-29','Easter Monday','Easter calendar'),
 ('2027-05-01','Labour Day','Public Holidays Act'),
 ('2027-06-01','Madaraka Day','Public Holidays Act'),
 ('2027-10-10','Mazingira Day','Public Holidays Act'),
 ('2027-10-20','Mashujaa Day','Public Holidays Act'),
 ('2027-12-12','Jamhuri Day','Public Holidays Act'),
 ('2027-12-25','Christmas Day','Public Holidays Act'),
 ('2027-12-26','Boxing Day','Public Holidays Act'),
 ('2028-01-01','New Year’s Day','Public Holidays Act'),
 ('2028-04-14','Good Friday','Easter calendar'),
 ('2028-04-17','Easter Monday','Easter calendar'),
 ('2028-05-01','Labour Day','Public Holidays Act'),
 ('2028-06-01','Madaraka Day','Public Holidays Act'),
 ('2028-10-10','Mazingira Day','Public Holidays Act'),
 ('2028-10-20','Mashujaa Day','Public Holidays Act'),
 ('2028-12-12','Jamhuri Day','Public Holidays Act'),
 ('2028-12-25','Christmas Day','Public Holidays Act'),
 ('2028-12-26','Boxing Day','Public Holidays Act')
on conflict (holiday_date) do update set holiday_name=excluded.holiday_name,gazette_reference=excluded.gazette_reference;

create or replace function public.shop_add_business_days(_start date,_days integer)
returns date language plpgsql stable security definer set search_path=''
as $$
declare
  v_date date := _start;
  v_count integer := 0;
begin
  if _days < 0 or _days > 60 then raise exception 'Business-day offset is outside the supported range'; end if;
  while v_count < _days loop
    v_date := v_date + 1;
    if extract(isodow from v_date) <> 7
       and not exists(select 1 from public.shop_kenya_public_holidays h where h.holiday_date=v_date) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_date;
end $$;
revoke all on function public.shop_add_business_days(date,integer) from public,anon,authenticated;
grant execute on function public.shop_add_business_days(date,integer) to service_role;

create or replace function private.shop_set_estimated_fulfillment_dates()
returns trigger language plpgsql set search_path=''
as $$
declare
  v_custom boolean := false;
  v_paid_date date;
begin
  if new.status='paid' and (tg_op='INSERT' or old.status is distinct from 'paid') then
    v_paid_date := (coalesce(new.paid_at,now()) at time zone 'Africa/Nairobi')::date;
    select exists(
      select 1 from public.shop_order_items i
      join public.shop_products p on p.id=i.product_id
      where i.order_id=new.id and coalesce(p.customization_enabled,false)=true
    ) into v_custom;
    if new.fulfillment='pickup' then
      new.estimated_ready_date := public.shop_add_business_days(v_paid_date,case when v_custom then 5 else 1 end);
      new.estimated_dispatch_date := null;
      new.estimated_delivery_from := null;
      new.estimated_delivery_to := null;
    else
      new.estimated_dispatch_date := public.shop_add_business_days(v_paid_date,case when v_custom then 5 else 1 end);
      new.estimated_ready_date := new.estimated_dispatch_date;
      new.estimated_delivery_from := public.shop_add_business_days(new.estimated_dispatch_date,1);
      new.estimated_delivery_to := public.shop_add_business_days(new.estimated_dispatch_date,5);
    end if;
  end if;
  return new;
end $$;
revoke all on function private.shop_set_estimated_fulfillment_dates() from public,anon,authenticated;
drop trigger if exists shop_orders_estimated_fulfillment_dates on public.shop_orders;
create trigger shop_orders_estimated_fulfillment_dates
before insert or update of status,paid_at on public.shop_orders
for each row execute function private.shop_set_estimated_fulfillment_dates();

-- Backfill estimates for already-paid orders without changing their payment or stock state.
update public.shop_orders
set estimated_ready_date=public.shop_add_business_days((paid_at at time zone 'Africa/Nairobi')::date,
  case when fulfillment='pickup' then 1 else 1 end),
    estimated_dispatch_date=case when fulfillment='delivery' then public.shop_add_business_days((paid_at at time zone 'Africa/Nairobi')::date,1) else null end,
    estimated_delivery_from=case when fulfillment='delivery' then public.shop_add_business_days(public.shop_add_business_days((paid_at at time zone 'Africa/Nairobi')::date,1),1) else null end,
    estimated_delivery_to=case when fulfillment='delivery' then public.shop_add_business_days(public.shop_add_business_days((paid_at at time zone 'Africa/Nairobi')::date,1),5) else null end
where status in ('paid','fulfilled') and paid_at is not null and estimated_ready_date is null;

commit;
