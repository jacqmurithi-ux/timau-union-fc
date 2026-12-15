begin;

-- Creator applications are inserted by the applicant as pending.
-- An authorised platform admin or club chairman must also be able to review
-- and approve/reject them; the trigger independently validates the transition.
drop policy if exists marketplace_creator_admin_update on public.marketplace_creators;
create policy marketplace_creator_admin_update
on public.marketplace_creators
for update to authenticated
using(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false))
with check(coalesce(private.is_active_platform_admin(auth.uid()) or 'chairman'=any(private.current_club_roles()),false));

notify pgrst,'reload schema';
commit;
