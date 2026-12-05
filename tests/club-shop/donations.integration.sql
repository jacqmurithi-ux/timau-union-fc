-- Verify donation storage is isolated from merchandise orders and finalization is idempotent.
do $$
declare v_result jsonb;
begin
  if not exists (select 1 from pg_class where oid='public.club_donations'::regclass and relrowsecurity) then
    raise exception 'Donations table must have RLS enabled';
  end if;
  if has_table_privilege('anon','public.club_donations','SELECT') then
    raise exception 'Anonymous users must not read donor records';
  end if;
  if has_function_privilege('anon','public.club_donation_finalize_payment(text,bigint,text,jsonb)','EXECUTE') then
    raise exception 'Anonymous users must not finalize donations';
  end if;

  insert into public.club_donations(donor_name,donor_email,donor_phone,amount_kes,reference)
  values('Test Donor','donor@example.org','0712345678',250,'TUF_DON_TEST_0001');

  insert into public.club_donations(donor_name,donor_email,donor_phone,amount_kes,reference,is_anonymous)
  values('Private Donor Name','anonymous@example.org','0712345678',100,'TUF_DON_ANON_TEST_0002',true);
  if not exists (select 1 from public.club_donations where reference='TUF_DON_ANON_TEST_0002' and is_anonymous=true and donor_name='Private Donor Name') then
    raise exception 'Anonymous preference or private donor identity was not stored';
  end if;

  v_result := public.club_donation_finalize_payment(
    'TUF_DON_TEST_0001',25000,'KES','{"domain":"test"}'::jsonb
  );
  if v_result->>'status' <> 'success' then raise exception 'Donation did not finalize'; end if;

  v_result := public.club_donation_finalize_payment(
    'TUF_DON_TEST_0001',25000,'KES','{"domain":"test"}'::jsonb
  );
  if v_result->>'already_finalized' <> 'true' then raise exception 'Donation finalization is not idempotent'; end if;

  begin
    perform public.club_donation_finalize_payment(
      'TUF_DON_TEST_0001',24900,'KES','{}'::jsonb
    );
    raise exception 'Incorrect donation amount was accepted';
  exception when others then
    if sqlerrm = 'Incorrect donation amount was accepted' then raise; end if;
  end;
end $$;
