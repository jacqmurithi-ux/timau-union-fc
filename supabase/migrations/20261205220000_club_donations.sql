begin;

create table if not exists public.club_donations (
  id uuid primary key default gen_random_uuid(),
  donor_name text not null check (length(btrim(donor_name)) between 2 and 160),
  donor_email text not null check (length(btrim(donor_email)) between 5 and 254),
  donor_phone text not null check (length(btrim(donor_phone)) between 7 and 32),
  amount_kes numeric(12,2) not null check (amount_kes >= 1),
  currency text not null default 'KES' check (currency = 'KES'),
  reference text not null unique,
  status text not null default 'initialized' check (status in ('initialized','success','failed')),
  provider text not null default 'paystack' check (provider = 'paystack'),
  provider_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

create index if not exists club_donations_created_at_idx
  on public.club_donations(created_at desc);
create index if not exists club_donations_status_created_at_idx
  on public.club_donations(status, created_at desc);

alter table public.club_donations enable row level security;
drop policy if exists club_donations_manager_read on public.club_donations;
create policy club_donations_manager_read on public.club_donations
  for select to authenticated using (private.shop_can_manage());
revoke all on public.club_donations from public, anon, authenticated;
grant select on public.club_donations to authenticated;

create or replace function public.club_donation_finalize_payment(
  _reference text, _amount_minor bigint, _currency text, _provider_payload jsonb
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_donation public.club_donations%rowtype;
begin
  select * into v_donation
  from public.club_donations
  where reference = _reference
  for update;

  if not found then raise exception 'Unknown donation reference'; end if;
  if _currency <> 'KES'
     or _amount_minor <> round(v_donation.amount_kes * 100)::bigint then
    raise exception 'Donation amount or currency mismatch';
  end if;

  if v_donation.status = 'success' then
    return jsonb_build_object('status','success','already_finalized',true);
  end if;

  update public.club_donations
  set status='success', provider_payload=_provider_payload, verified_at=now()
  where id=v_donation.id;

  return jsonb_build_object('status','success','already_finalized',false);
end;
$$;

revoke all on function public.club_donation_finalize_payment(text,bigint,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.club_donation_finalize_payment(text,bigint,text,jsonb)
  to service_role;

commit;
