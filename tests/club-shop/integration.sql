\set ON_ERROR_STOP on
-- All four exposed shop tables must enforce RLS.
do $$
begin
 if not (select relrowsecurity from pg_class where oid='public.shop_products'::regclass) then raise exception 'shop_products RLS disabled'; end if;
 if not (select relrowsecurity from pg_class where oid='public.shop_orders'::regclass) then raise exception 'shop_orders RLS disabled'; end if;
 if not (select relrowsecurity from pg_class where oid='public.shop_order_items'::regclass) then raise exception 'shop_order_items RLS disabled'; end if;
 if not (select relrowsecurity from pg_class where oid='public.shop_payments'::regclass) then raise exception 'shop_payments RLS disabled'; end if;
 if to_regprocedure('public.shop_manager_access()') is null then raise exception 'Shop manager RPC is missing'; end if;
 if (select prosecdef from pg_proc where oid='public.shop_manager_access()'::regprocedure) then raise exception 'Shop manager RPC must be SECURITY INVOKER'; end if;
 if has_function_privilege('anon','public.shop_manager_access()','EXECUTE') then raise exception 'anon can inspect manager access'; end if;
 if not has_function_privilege('authenticated','public.shop_manager_access()','EXECUTE') then raise exception 'authenticated cannot inspect manager access'; end if;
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

-- Migration security and indexing contracts.
do $fn$
begin
 if to_regclass('public.shop_order_items_order_id_idx') is null then raise exception 'Missing order-item order index'; end if;
 if to_regclass('public.shop_order_items_product_id_idx') is null then raise exception 'Missing order-item product index'; end if;
 if to_regclass('public.shop_orders_reservation_lookup_idx') is null then raise exception 'Missing reservation lookup index'; end if;
 if to_regclass('private.shop_checkout_rate_limits') is null then raise exception 'Missing private checkout rate-limit table'; end if;
 if has_function_privilege('anon','private.shop_checkout_rate_limit(text)','EXECUTE') then raise exception 'anon can invoke checkout rate limiter'; end if;
end $fn$;

-- Platform Admin, Chairman, combined Platform Admin + Chairman and non-manager checks.
set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
do $$ begin
 if not private.shop_can_manage() then raise exception 'Platform Admin-only access denied'; end if;
 if not public.shop_manager_access() then raise exception 'Platform Admin manager RPC denied'; end if;
end $$;
insert into public.shop_products(id,name,price_kes,stock_quantity,active)
values('20000000-0000-4000-8000-000000000005','Admin-created test item',75,1,false);
do $audit$
declare v_created_by uuid; v_updated_by uuid; v_updated_at timestamptz;
begin
 select created_by into v_created_by from public.shop_products where id='20000000-0000-4000-8000-000000000005';
 if v_created_by is distinct from auth.uid() then raise exception 'created_by was not assigned from auth.uid() on insert'; end if;
 begin
   update public.shop_products
   set created_by='10000000-0000-4000-8000-000000000004'
   where id='20000000-0000-4000-8000-000000000005';
   raise exception 'created_by mutation unexpectedly succeeded';
 exception when raise_exception then
   if sqlerrm='created_by mutation unexpectedly succeeded' then raise; end if;
 end;
 update public.shop_products
 set updated_by='10000000-0000-4000-8000-000000000004',
     updated_at='2000-01-01 00:00:00+00'
 where id='20000000-0000-4000-8000-000000000005';
 select created_by,updated_by,updated_at
 into v_created_by,v_updated_by,v_updated_at
 from public.shop_products where id='20000000-0000-4000-8000-000000000005';
 if v_created_by is distinct from auth.uid() then raise exception 'created_by changed after creation'; end if;
 if v_updated_by is distinct from auth.uid() then raise exception 'updated_by was not assigned from authenticated database identity'; end if;
 if v_updated_at<='2000-01-01 00:00:00+00' then raise exception 'updated_at was not generated by the database'; end if;
end $audit$;
reset role;

set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
do $$ begin
 if not private.shop_can_manage() then raise exception 'Chairman-only access denied'; end if;
 if not public.shop_manager_access() then raise exception 'Chairman manager RPC denied'; end if;
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000004';
do $$ begin if not private.shop_can_manage() then raise exception 'Combined Platform Admin/Chairman access was not recognized'; end if; end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000003';
do $$
begin
 if private.shop_can_manage() then raise exception 'Treasurer incorrectly has shop manager access'; end if;
 if public.shop_manager_access() then raise exception 'Treasurer manager RPC incorrectly granted access'; end if;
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


-- Per-IP limiter permits twelve attempts in a ten-minute window, then denies.
set role service_role;
do $fn$
declare i integer; v_allowed boolean;
begin
 for i in 1..12 loop
   select private.shop_checkout_rate_limit(repeat('a',64)) into v_allowed;
   if not v_allowed then raise exception 'Rate limiter blocked request % too early',i; end if;
 end loop;
 select private.shop_checkout_rate_limit(repeat('a',64)) into v_allowed;
 if v_allowed then raise exception 'Rate limiter did not block request thirteen'; end if;
end $fn$;
reset role;

-- Successful Paystack events for failed/cancelled orders must not deduct inventory.
update public.shop_products set stock_quantity=2 where id='20000000-0000-4000-8000-000000000001';
select (public.shop_create_order('[{"product_id":"20000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,'Failed State','failed-state@example.org','0712345678','pickup','')->>'order_id') as failed_order_id \gset
insert into public.shop_payments(order_id,reference,amount_kes) values(:'failed_order_id','ci-payment-failed-state',100);
update public.shop_orders set status='payment_failed' where id=:'failed_order_id';
select public.shop_finalize_payment('ci-payment-failed-state',10000,'KES','{"status":"success"}'::jsonb);
select (public.shop_create_order('[{"product_id":"20000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,'Cancelled State','cancelled-state@example.org','0712345678','pickup','')->>'order_id') as cancelled_order_id \gset
insert into public.shop_payments(order_id,reference,amount_kes) values(:'cancelled_order_id','ci-payment-cancelled-state',100);
update public.shop_orders set status='cancelled' where id=:'cancelled_order_id';
select public.shop_finalize_payment('ci-payment-cancelled-state',10000,'KES','{"status":"success"}'::jsonb);
do $fn$
begin
 if (select status from public.shop_orders where id=(select order_id from public.shop_payments where reference='ci-payment-failed-state')) <> 'payment_review' then raise exception 'Failed order not held for payment review'; end if;
 if (select status from public.shop_orders where id=(select order_id from public.shop_payments where reference='ci-payment-cancelled-state')) <> 'payment_review' then raise exception 'Cancelled order not held for payment review'; end if;
 if (select stock_quantity from public.shop_products where id='20000000-0000-4000-8000-000000000001') <> 2 then raise exception 'Failed/cancelled payment deducted inventory'; end if;
end $fn$;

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
