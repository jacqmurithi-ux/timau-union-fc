begin;

-- A creator ledger line is "paid" only when the sum of allocations belonging
-- to payouts that have actually been settled covers the full commission.
-- Approved-but-unpaid allocations reserve availability, but must not appear paid.
create or replace function public.marketplace_admin_mark_payout_paid(_payout_id uuid,_reference text,_note text default '')
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_p public.marketplace_payouts%rowtype; v_allocated numeric(12,2);
begin
 if not coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false) then
   raise exception 'Not authorised to reconcile creator payouts';
 end if;
 if length(btrim(coalesce(_reference,'')))<3 then raise exception 'Enter the verified bank or M-Pesa payout reference'; end if;
 select * into v_p from public.marketplace_payouts where id=_payout_id for update;
 if not found or v_p.status<>'approved' then raise exception 'Only approved payouts can be marked paid'; end if;
 select coalesce(sum(amount_kes),0) into v_allocated
 from public.marketplace_payout_allocations where payout_id=_payout_id;
 if v_allocated<>v_p.amount_kes then raise exception 'Payout allocation total does not match approved payout amount'; end if;
 update public.marketplace_payouts
 set status='paid',payout_reference=btrim(_reference),paid_at=now(),notes=left(coalesce(_note,''),1000)
 where id=_payout_id;
 update public.marketplace_creator_ledger l
 set status='paid'
 where l.id in (
   select a.ledger_id
   from public.marketplace_payout_allocations a
   join public.marketplace_payouts p on p.id=a.payout_id
   where p.status='paid'
   group by a.ledger_id
   having sum(a.amount_kes)>=(select x.commission_amount_kes from public.marketplace_creator_ledger x where x.id=a.ledger_id)
 );
 insert into public.marketplace_payout_events(payout_id,actor_id,from_status,to_status,note)
 values(_payout_id,auth.uid(),'approved','paid',left(coalesce(_note,''),1000));
 return true;
end $$;
revoke all on function public.marketplace_admin_mark_payout_paid(uuid,text,text) from public,anon;
grant execute on function public.marketplace_admin_mark_payout_paid(uuid,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
