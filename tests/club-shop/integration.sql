\set ON_ERROR_STOP on
-- All four exposed shop tables must enforce RLS.
do $$
begin
 if not (select relrowsecurity from pg_class where oid='public.shop_products'::regclass) then raise exception 'shop_products RLS disabled'; end if;
 if not (select relrowsecurity from pg_class where oid='public.shop_orders'::regclass) then raise exception 'shop_orders RLS disabled'; end if;
 if not (select relrowsecurity from pg_class where oid='public.shop_order_items'::regclass) then raise exception 'shop_order_items RLS disabled'; end if;
 if not (select relrowsecurity from pg_class where oid='public.shop_payments'::regclass) then raise exception 'shop_payments RLS disabled'; end if;
 if has_function_privilege('anon','public.shop_create_order(jsonb,text,text,text,text,text)','EXECUTE') then raise exception 'anon can create orders'; end if;
 if has_function_privilege('authenticated','public.shop_create_order(jsonb,text,text,text,text,text)','EXECUTE') then raise exception 'authenticated can create orders'; end if;
 if has_function_privilege('anon','public.shop_expire_orders()','EXECUTE') then raise exception 'anon can expire orders'; end if;
 if has_function_privilege('anon','public.shop_finalize_payment(text,bigint,text,jsonb)','EXECUTE') then raise exception 'anon can finalize payments'; end if;
 if has_function_privilege('authenticated','public.shop_expire_orders()','EXECUTE') then raise exception 'authenticated can expire orders'; end if;
 if has_function_privilege('authenticated','public.shop_finalize_payment(text,bigint,text,jsonb)','EXECUTE') then raise exception 'authenticated can finalize payments'; end if;
 if not has_function_privilege('service_role','public.shop_create_order(jsonb,text,text,text,text,text)','EXECUTE') then raise exception 'service_role cannot create orders'; end if;
end $$;

insert into public.shop_products(id,name,description,price_kes,stock_quantity,active)
values
 ('20000000-0000-4000-8000-000000000001','Test shirt','CI fixture only',100,10,true),
 ('20000000-0000-4000-8000-000000000002','Inactive test item','CI fixture only',100,5,false),
 ('20000000-0000-4000-8000-000000000003','Concurrency test item','CI fixture only',50,1,true);

-- Platform Admin, Chairman, combined Platform Admin + Chairman and non-manager checks.
set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
do $$ begin if not public.shop_manager_access() then raise exception 'Platform Admin-only access denied'; end if; end $$;
insert into public.shop_products(name,price_kes,stock_quantity,active,created_by)
values('Admin-created test item',75,1,false,auth.uid());
reset role;

set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
do $$ begin if not public.shop_manager_access() then raise exception 'Chairman-only access denied'; end if; end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000004';
do $$ begin if not public.shop_manager_access() then raise exception 'Combined Platform Admin/Chairman access was not recognized'; end if; end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000003';
do $$
begin
 if public.shop_manager_access() then raise exception 'Treasurer incorrectly has shop manager access'; end if;
 begin
   insert into public.shop_products(name,price_kes,stock_quantity,active,created_by)
   values('Forbidden test item',75,1,false,auth.uid());
   raise exception 'Non-manager product insert unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

-- Public can read active catalogue items only.
set role anon;
do $$
declare v_count integer;
begin
 select count(*) into v_count from public.shop_products;
 if v_count<>2 then raise exception 'Anon catalogue should contain two active products; got %',v_count; end if;
end $$;
reset role;

-- Service role creates a reservation. Stock is reserved, not decremented.
set role service_role;
select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb,
 'CI Customer','ci-customer@example.org','0712345678','pickup',''
)->>'order_id') as reserved_order_id \gset
insert into public.shop_payments(order_id,reference,amount_kes)
values(:'reserved_order_id','ci-payment-paid',200);
do $$
begin
 if (select stock_quantity from public.shop_products where id='20000000-0000-4000-8000-000000000001')<>10 then raise exception 'Pending reservation changed physical stock'; end if;
 if (select sum(oi.quantity) from public.shop_order_items oi where oi.order_id=(select order_id from public.shop_payments where reference='ci-payment-paid'))<>2 then raise exception 'Reservation quantity incorrect'; end if;
end $$;
select public.shop_finalize_payment('ci-payment-paid',20000,'KES','{"status":"success"}'::jsonb);
select public.shop_finalize_payment('ci-payment-paid',20000,'KES','{"status":"success"}'::jsonb);
do $$
begin
 if (select stock_quantity from public.shop_products where id='20000000-0000-4000-8000-000000000001')<>8 then raise exception 'Paid order did not deduct stock exactly once'; end if;
 if (select status from public.shop_orders where id=(select order_id from public.shop_payments where reference='ci-payment-paid'))<>'paid' then raise exception 'Order not marked paid'; end if;
end $$;

-- Expiry frees reservations; a late verified payment with no remaining stock is held for review.
update public.shop_products set stock_quantity=1 where id='20000000-0000-4000-8000-000000000001';
select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
 'Late Customer','late-customer@example.org','0712345678','pickup',''
)->>'order_id') as late_order_id \gset
insert into public.shop_payments(order_id,reference,amount_kes)
values(:'late_order_id','ci-payment-late',100);
update public.shop_orders set reservation_expires_at=now()-interval '1 minute' where id=(select order_id from public.shop_payments where reference='ci-payment-late');
select public.shop_expire_orders();
select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
 'Next Customer','next-customer@example.org','0712345678','pickup',''
)->>'order_id') as next_order_id \gset
insert into public.shop_payments(order_id,reference,amount_kes)
values(:'next_order_id','ci-payment-next',100);
select public.shop_finalize_payment('ci-payment-next',10000,'KES','{"status":"success"}'::jsonb);
select public.shop_finalize_payment('ci-payment-late',10000,'KES','{"status":"success"}'::jsonb);
do $$
begin
 if (select status from public.shop_orders where id=(select order_id from public.shop_payments where reference='ci-payment-late'))<>'payment_review' then raise exception 'Late payment without stock not moved to payment_review'; end if;
 if (select stock_quantity from public.shop_products where id='20000000-0000-4000-8000-000000000001')<>0 then raise exception 'Late payment review incorrectly deducted stock'; end if;
end $$;

-- Stock edits cannot consume units held by active reservations.
update public.shop_products set stock_quantity=1 where id='20000000-0000-4000-8000-000000000001';
select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
 'Guard Customer','guard-customer@example.org','0712345678','pickup',''
)->>'order_id') as guard_order_id \gset
do $$
begin
 begin
  update public.shop_products set stock_quantity=0 where id='20000000-0000-4000-8000-000000000001';
  raise exception 'Stock reduction below active reservation unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm='Stock reduction below active reservation unexpectedly succeeded' then raise; end if;
 end;
end $$;
update public.shop_orders set reservation_expires_at=now()-interval '1 minute' where customer_email='guard-customer@example.org';
select public.shop_expire_orders();

-- Invalid email and inactive product are rejected by the canonical order RPC.
do $$
begin
 begin
  perform public.shop_create_order('[{"product_id":"20000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,'Bad Email','not-an-email','0712345678','pickup','');
  raise exception 'Malformed email unexpectedly accepted';
 exception when raise_exception then
  if sqlerrm='Malformed email unexpectedly accepted' then raise; end if;
 end;
 begin
  perform public.shop_create_order('[{"product_id":"20000000-0000-4000-8000-000000000002","quantity":1}]'::jsonb,'Inactive Product','inactive@example.org','0712345678','pickup','');
  raise exception 'Inactive product unexpectedly accepted';
 exception when raise_exception then
  if sqlerrm='Inactive product unexpectedly accepted' then raise; end if;
 end;
end $$;
reset role;
