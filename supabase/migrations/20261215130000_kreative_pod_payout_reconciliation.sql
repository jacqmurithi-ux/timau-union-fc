begin;

-- Creator public profile fields and shareable storefront identity.
alter table public.marketplace_creators
 add column if not exists banner_url text,
 add column if not exists contact_public boolean not null default false;

-- A payout can consume several earned order lines; keep exact allocation history.
alter table public.marketplace_creator_ledger add column if not exists allocated_amount_kes numeric(12,2) not null default 0 check(allocated_amount_kes>=0 and allocated_amount_kes<=commission_amount_kes);

create table if not exists public.marketplace_payout_allocations(
 id uuid primary key default gen_random_uuid(),
 payout_id uuid not null references public.marketplace_payouts(id) on delete restrict,
 ledger_id uuid not null references public.marketplace_creator_ledger(id) on delete restrict,
 amount_kes numeric(12,2) not null check(amount_kes>0),
 created_at timestamptz not null default now(),
 unique(payout_id,ledger_id)
);
create table if not exists public.marketplace_payout_events(
 id uuid primary key default gen_random_uuid(),
 payout_id uuid not null references public.marketplace_payouts(id) on delete restrict,
 actor_id uuid references auth.users(id),
 from_status text,
 to_status text not null,
 note text not null default '' check(length(note)<=1000),
 created_at timestamptz not null default now()
);
alter table public.marketplace_payout_allocations enable row level security;
alter table public.marketplace_payout_events enable row level security;
drop policy if exists marketplace_payout_alloc_owner_read on public.marketplace_payout_allocations;
create policy marketplace_payout_alloc_owner_read on public.marketplace_payout_allocations for select to authenticated using(exists(select 1 from public.marketplace_payouts p join public.marketplace_creators c on c.id=p.creator_id where p.id=payout_id and c.user_id=auth.uid()));
drop policy if exists marketplace_payout_alloc_admin_read on public.marketplace_payout_allocations;
create policy marketplace_payout_alloc_admin_read on public.marketplace_payout_allocations for select to authenticated using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));
drop policy if exists marketplace_payout_events_owner_read on public.marketplace_payout_events;
create policy marketplace_payout_events_owner_read on public.marketplace_payout_events for select to authenticated using(exists(select 1 from public.marketplace_payouts p join public.marketplace_creators c on c.id=p.creator_id where p.id=payout_id and c.user_id=auth.uid()));
drop policy if exists marketplace_payout_events_admin_read on public.marketplace_payout_events;
create policy marketplace_payout_events_admin_read on public.marketplace_payout_events for select to authenticated using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));
grant select on public.marketplace_payout_allocations,public.marketplace_payout_events to authenticated;
revoke insert,update,delete on public.marketplace_payout_allocations,public.marketplace_payout_events from anon,authenticated;

create or replace function public.marketplace_creator_request_payout(_amount numeric)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_creator public.marketplace_creators%rowtype; v_available numeric(12,2); v_id uuid;
begin
 select * into v_creator from public.marketplace_creators where user_id=auth.uid() and status='approved' for update;
 if not found then raise exception 'Approved creator account required'; end if;
 if _amount is null or _amount<=0 or round(_amount,2)<>_amount then raise exception 'Enter a valid payout amount'; end if;
 select coalesce(sum(l.commission_amount_kes-l.allocated_amount_kes),0) into v_available
 from public.marketplace_creator_ledger l where l.creator_id=v_creator.id and l.status in ('pending','approved');
 if _amount>v_available then raise exception 'Requested amount exceeds available earnings'; end if;
 insert into public.marketplace_payouts(creator_id,amount_kes,status) values(v_creator.id,_amount,'requested') returning id into v_id;
 insert into public.marketplace_payout_events(payout_id,actor_id,from_status,to_status,note)
 values(v_id,auth.uid(),null,'requested','Creator payout request');
 return v_id;
end $$;
revoke all on function public.marketplace_creator_request_payout(numeric) from public,anon;
grant execute on function public.marketplace_creator_request_payout(numeric) to authenticated;

create or replace function public.marketplace_admin_review_payout(_payout_id uuid,_decision text,_note text default '')
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_p public.marketplace_payouts%rowtype; v_available numeric(12,2); v_left numeric(12,2); v_l public.marketplace_creator_ledger%rowtype; v_alloc numeric(12,2);
begin
 if not coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false) then raise exception 'Not authorised to review creator payouts'; end if;
 if _decision not in ('approved','rejected') then raise exception 'Decision must be approved or rejected'; end if;
 perform 1 from public.marketplace_creators where id=(select creator_id from public.marketplace_payouts where id=_payout_id) for update;
 select * into v_p from public.marketplace_payouts where id=_payout_id for update;
 if not found or v_p.status<>'requested' then raise exception 'Payout is not awaiting review'; end if;
 select coalesce(sum(l.commission_amount_kes-l.allocated_amount_kes),0) into v_available from public.marketplace_creator_ledger l where l.creator_id=v_p.creator_id and l.status in ('pending','approved');
 if _decision='approved' and v_available<v_p.amount_kes then raise exception 'Available earnings have changed; reconcile before approval'; end if;
 update public.marketplace_payouts set status=_decision,reviewed_at=now(),reviewed_by=auth.uid(),notes=left(coalesce(_note,''),1000) where id=_payout_id;
 insert into public.marketplace_payout_events(payout_id,actor_id,from_status,to_status,note) values(_payout_id,auth.uid(),'requested',_decision,left(coalesce(_note,''),1000));
 if _decision='approved' then
   v_left:=v_p.amount_kes;
   for v_l in select * from public.marketplace_creator_ledger where creator_id=v_p.creator_id and status in ('pending','approved') and allocated_amount_kes<commission_amount_kes order by created_at,id for update loop
     exit when v_left<=0;
     v_alloc:=least(v_left,v_l.commission_amount_kes-v_l.allocated_amount_kes);
     insert into public.marketplace_payout_allocations(payout_id,ledger_id,amount_kes) values(_payout_id,v_l.id,v_alloc);
     update public.marketplace_creator_ledger set allocated_amount_kes=allocated_amount_kes+v_alloc, status=case when allocated_amount_kes+v_alloc>=commission_amount_kes then 'approved' else 'pending' end where id=v_l.id;
     v_left:=v_left-v_alloc;
   end loop;
   if v_left<>0 then raise exception 'Payout allocation could not be reconciled'; end if;
 end if;
 return true;
end $$;
revoke all on function public.marketplace_admin_review_payout(uuid,text,text) from public,anon;
grant execute on function public.marketplace_admin_review_payout(uuid,text,text) to authenticated;

create or replace function public.marketplace_admin_mark_payout_paid(_payout_id uuid,_reference text,_note text default '')
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_p public.marketplace_payouts%rowtype; v_a record; v_allocated numeric(12,2);
begin
 if not coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false) then raise exception 'Not authorised to reconcile creator payouts'; end if;
 if length(btrim(coalesce(_reference,'')))<3 then raise exception 'Enter the verified bank or M-Pesa payout reference'; end if;
 select * into v_p from public.marketplace_payouts where id=_payout_id for update;
 if not found or v_p.status<>'approved' then raise exception 'Only approved payouts can be marked paid'; end if;
 select coalesce(sum(amount_kes),0) into v_allocated from public.marketplace_payout_allocations where payout_id=_payout_id;
 if v_allocated<>v_p.amount_kes then raise exception 'Payout allocation total does not match approved payout amount'; end if;
 if exists(select 1 from public.marketplace_payout_allocations a join public.marketplace_creator_ledger l on l.id=a.ledger_id where a.payout_id=_payout_id and l.allocated_amount_kes<l.commission_amount_kes) then
   -- Partial ledger rows may be paid only when the cumulative allocations are fully covered.
   if exists(select 1 from public.marketplace_payout_allocations a join public.marketplace_creator_ledger l on l.id=a.ledger_id where a.payout_id=_payout_id and l.status not in ('pending','approved')) then raise exception 'Payout allocations are not in a payable state'; end if;
 end if;
 update public.marketplace_payouts set status='paid',payout_reference=btrim(_reference),paid_at=now(),notes=left(coalesce(_note,''),1000) where id=_payout_id;
 update public.marketplace_creator_ledger l set status='paid'
 where l.id in (
   select a.ledger_id from public.marketplace_payout_allocations a
   join public.marketplace_payouts p on p.id=a.payout_id
   where p.status='paid'
   group by a.ledger_id
   having sum(a.amount_kes)>=(select x.commission_amount_kes from public.marketplace_creator_ledger x where x.id=a.ledger_id)
 );
 insert into public.marketplace_payout_events(payout_id,actor_id,from_status,to_status,note) values(_payout_id,auth.uid(),'approved','paid',left(coalesce(_note,''),1000));
 return true;
end $$;
revoke all on function public.marketplace_admin_mark_payout_paid(uuid,text,text) from public,anon;
grant execute on function public.marketplace_admin_mark_payout_paid(uuid,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
