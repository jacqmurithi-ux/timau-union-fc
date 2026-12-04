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


-- The public RPCs are invoker wrappers; privileged implementation functions
-- remain private and enforce the active Admin/Chairman capability themselves.
do $rpc_contract$
begin
 if (select prosecdef from pg_proc where oid='public.shop_adjust_stock(uuid,integer,text)'::regprocedure) then raise exception 'Public stock adjustment RPC must be SECURITY INVOKER'; end if;
 if (select prosecdef from pg_proc where oid='public.shop_mark_fulfilled(uuid)'::regprocedure) then raise exception 'Public fulfilment RPC must be SECURITY INVOKER'; end if;
 if not (select prosecdef from pg_proc where oid='private.shop_adjust_stock_impl(uuid,integer,text)'::regprocedure) then raise exception 'Private stock adjustment implementation must be SECURITY DEFINER'; end if;
 if not (select prosecdef from pg_proc where oid='private.shop_mark_fulfilled_impl(uuid)'::regprocedure) then raise exception 'Private fulfilment implementation must be SECURITY DEFINER'; end if;
 if has_function_privilege('anon','public.shop_adjust_stock(uuid,integer,text)','EXECUTE') then raise exception 'anon can adjust shop stock'; end if;
 if has_function_privilege('anon','public.shop_mark_fulfilled(uuid)','EXECUTE') then raise exception 'anon can mark shop orders fulfilled'; end if;
 if not has_function_privilege('authenticated','public.shop_adjust_stock(uuid,integer,text)','EXECUTE') then raise exception 'authenticated cannot call stock adjustment wrapper'; end if;
 if not has_function_privilege('authenticated','public.shop_mark_fulfilled(uuid)','EXECUTE') then raise exception 'authenticated cannot call fulfilment wrapper'; end if;
 if to_regclass('public.shop_stock_movements_actor_id_idx') is null then raise exception 'Missing stock-ledger actor foreign-key index'; end if;
 if to_regclass('public.shop_stock_movements_order_id_idx') is null then raise exception 'Missing stock-ledger order foreign-key index'; end if;
end $rpc_contract$;

insert into public.shop_products(id,name,description,price_kes,stock_quantity,active)
values
 ('20000000-0000-4000-8000-000000000001','Test shirt','CI fixture only',100,10,true),
 ('20000000-0000-4000-8000-000000000002','Inactive test item','CI fixture only',100,5,false),
 ('20000000-0000-4000-8000-000000000003','Concurrency test item','CI fixture only',50,1,true);


-- The second migration's deliberately unpublished test product and its opening
-- stock must be present exactly as reviewed.
do $ledger_seed$
declare v_product public.shop_products%rowtype; v_opening integer;
begin
 select * into v_product from public.shop_products where name='Test Item – Club Shop';
 if not found then raise exception 'Approved test product was not seeded'; end if;
 if v_product.category<>'Test Items' or v_product.description<>'Clearly labelled KSh 10 test product for controlled checkout and stock testing.'
    or v_product.price_kes<>10 or v_product.stock_quantity<>2 or v_product.active then
   raise exception 'Test product configuration does not match the approved unpublished KSh 10 / stock 2 fixture';
 end if;
 select count(*) into v_opening from public.shop_stock_movements
 where product_id=v_product.id and movement_type='opening_stock'
   and quantity_change=2 and quantity_before=0 and quantity_after=2;
 if v_opening<>1 then raise exception 'Test product must have exactly one opening-stock movement'; end if;
 if exists(select 1 from public.shop_products where name='Test Item – Club Shop' and active) then
   raise exception 'Test product must remain unpublished';
 end if;
end $ledger_seed$;

-- Application roles cannot write directly to the stock ledger, including
-- service_role; stock logging and the audited manager RPC are the write paths.
do $ledger_privileges$
begin
 if has_table_privilege('anon','public.shop_stock_movements','INSERT')
    or has_table_privilege('anon','public.shop_stock_movements','UPDATE')
    or has_table_privilege('anon','public.shop_stock_movements','DELETE')
    or has_table_privilege('anon','public.shop_stock_movements','TRUNCATE') then
   raise exception 'anon has a stock-ledger write privilege';
 end if;
 if has_table_privilege('authenticated','public.shop_stock_movements','INSERT')
    or has_table_privilege('authenticated','public.shop_stock_movements','UPDATE')
    or has_table_privilege('authenticated','public.shop_stock_movements','DELETE')
    or has_table_privilege('authenticated','public.shop_stock_movements','TRUNCATE') then
   raise exception 'authenticated has a stock-ledger write privilege';
 end if;
 if has_table_privilege('service_role','public.shop_stock_movements','INSERT')
    or has_table_privilege('service_role','public.shop_stock_movements','UPDATE')
    or has_table_privilege('service_role','public.shop_stock_movements','DELETE')
    or has_table_privilege('service_role','public.shop_stock_movements','TRUNCATE') then
   raise exception 'service_role has a stock-ledger write privilege';
 end if;
 if has_table_privilege('anon','public.shop_stock_movements','SELECT') then
   raise exception 'anon can read the stock ledger';
 end if;
 if not has_table_privilege('authenticated','public.shop_stock_movements','SELECT') then
   raise exception 'authenticated manager role cannot query the stock ledger';
 end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.shop_stock_movements'::regclass
               and tgname='shop_stock_movements_no_update' and not tgisinternal) then
   raise exception 'Append-only ledger trigger is missing';
 end if;
end $ledger_privileges$;

-- Verify the immutable trigger itself rejects owner-level UPDATE and DELETE.
do $ledger_immutable$
declare v_id uuid;
begin
 select id into v_id from public.shop_stock_movements order by created_at limit 1;
 begin
   update public.shop_stock_movements set reason='tampered' where id=v_id;
   raise exception 'Stock movement UPDATE unexpectedly succeeded';
 exception when raise_exception then
   if sqlerrm='Stock movement UPDATE unexpectedly succeeded' then raise; end if;
   if sqlerrm<>'Stock movement history is immutable' then raise; end if;
 end;
 begin
   delete from public.shop_stock_movements where id=v_id;
   raise exception 'Stock movement DELETE unexpectedly succeeded';
 exception when raise_exception then
   if sqlerrm='Stock movement DELETE unexpectedly succeeded' then raise; end if;
   if sqlerrm<>'Stock movement history is immutable' then raise; end if;
 end;
end $ledger_immutable$;

-- A manager adjustment must update stock and create one attributable movement.
set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
select public.shop_adjust_stock(
 (select id from public.shop_products where name='Test Item – Club Shop'),3,'CI manager stock adjustment'
);
do $ledger_adjust$
declare v_product_id uuid; v_count integer;
begin
 select id into v_product_id from public.shop_products where name='Test Item – Club Shop';
 if (select stock_quantity from public.shop_products where id=v_product_id)<>5 then
   raise exception 'Manager stock adjustment did not set stock to five';
 end if;
 select count(*) into v_count from public.shop_stock_movements
 where product_id=v_product_id and movement_type='adjustment'
   and quantity_change=3 and quantity_before=2 and quantity_after=5
   and reason='CI manager stock adjustment' and actor_id=auth.uid() and order_id is null;
 if v_count<>1 then raise exception 'Manager adjustment must create exactly one correctly attributed ledger row'; end if;
 begin
   update public.shop_products set stock_quantity=4 where id=v_product_id;
   raise exception 'Direct manager stock update unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $ledger_adjust$;
reset role;

-- A non-manager cannot use the stock-adjustment RPC.
set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000003';
do $ledger_denied$
declare v_product_id uuid;
begin
 select id into v_product_id from public.shop_products where name='Test Item – Club Shop';
 begin
   perform public.shop_adjust_stock(v_product_id,1,'Unauthorized CI adjustment');
   raise exception 'Treasurer stock adjustment unexpectedly succeeded';
 exception when raise_exception then
   if sqlerrm='Treasurer stock adjustment unexpectedly succeeded' then raise; end if;
   if sqlerrm<>'Not authorised' then raise; end if;
 end;
end $ledger_denied$;
do $ledger_rls$
begin
 if exists(select 1 from public.shop_stock_movements) then
   raise exception 'Non-manager can read stock ledger rows';
 end if;
end $ledger_rls$;
reset role;

-- Service-role direct insert/update/delete/truncate are denied at the grant layer.
set role service_role;
do $ledger_service_denied$
begin
 begin
   insert into public.shop_stock_movements(product_id,movement_type,quantity_change,quantity_before,quantity_after,reason)
   select id,'adjustment',1,2,3,'forged movement' from public.shop_products where name='Test Item – Club Shop';
   raise exception 'Direct service_role ledger insert unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
 begin
   update public.shop_stock_movements set reason='forged' where false;
   raise exception 'Direct service_role ledger update unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
 begin
   delete from public.shop_stock_movements where false;
   raise exception 'Direct service_role ledger delete unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
 begin
   execute 'truncate table public.shop_stock_movements';
   raise exception 'Direct service_role ledger truncate unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $ledger_service_denied$;
reset role;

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
 if public.shop_adjust_stock((select id from public.shop_products where name='Test Item – Club Shop'),1,'CI manager adjustment')<>6 then
   raise exception 'Authorized manager stock adjustment returned wrong balance';
 end if;
 if (select stock_quantity from public.shop_products where name='Test Item – Club Shop')<>6 then
   raise exception 'Authorized manager stock adjustment did not update stock';
 end if;
end $$;
insert into public.shop_products(id,name,price_kes,stock_quantity,active)
values('20000000-0000-4000-8000-000000000005','Admin-created test item',75,1,false);
-- Run the adversarial column-mutation probe as the database owner while
-- retaining the authenticated JWT subject. This bypasses table grants so the
-- audit trigger itself is exercised; separate tests verify manager/RLS grants.
reset role;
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
   perform public.shop_adjust_stock((select id from public.shop_products where name='Test Item – Club Shop'),1,'Unauthorized Treasurer adjustment');
   raise exception 'Treasurer stock adjustment unexpectedly succeeded';
 exception when raise_exception then
   if sqlerrm='Treasurer stock adjustment unexpectedly succeeded' then raise; end if;
   if sqlerrm<>'Not authorised' then raise; end if;
 end;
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
 if (select count(*) from public.shop_stock_movements sm join public.shop_payments p on p.order_id=sm.order_id where p.reference='ci-payment-paid' and sm.movement_type='sale' and sm.quantity_change=-2 and sm.quantity_before=10 and sm.quantity_after=8 and sm.reason='Stock deducted after verified Paystack payment')<>1 then raise exception 'Paid order must create exactly one correctly linked sale movement'; end if;
end $$;

-- Chairman can fulfil a paid order through the SECURITY INVOKER wrapper.
reset role;
set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
select public.shop_mark_fulfilled((select order_id from public.shop_payments where reference='ci-payment-paid'));
do $fulfil_check$
begin
 if (select status from public.shop_orders where id=(select order_id from public.shop_payments where reference='ci-payment-paid'))<>'fulfilled' then
   raise exception 'Authorized Chairman could not fulfil a paid order';
 end if;
end $fulfil_check$;
reset role;
set role service_role;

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

-- An empty order receiving a verified payment must be held for manual review.
-- Simulate a privileged-path anomaly by removing line items after reservation.
select (public.shop_create_order(
 '[{"product_id":"20000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
 'Empty Order Guard','empty-order@example.org','0712345678','pickup',''
)->>'order_id') as empty_order_id \gset
insert into public.shop_payments(order_id,reference,amount_kes)
values(:'empty_order_id','ci-payment-empty-order',100);
delete from public.shop_order_items where order_id=:'empty_order_id';
select public.shop_finalize_payment('ci-payment-empty-order',10000,'KES','{"status":"success","test":"empty-order"}'::jsonb);
do $empty_order_guard$
begin
 if (select status from public.shop_orders where id=(select order_id from public.shop_payments where reference='ci-payment-empty-order')) <> 'payment_review' then
   raise exception 'Empty order was not moved to payment_review';
 end if;
 if (select status from public.shop_payments where reference='ci-payment-empty-order') <> 'success' then
   raise exception 'Verified payment evidence was not retained for empty order';
 end if;
 if (select count(*) from public.shop_stock_movements where order_id=(select order_id from public.shop_payments where reference='ci-payment-empty-order') and movement_type='sale') <> 0 then
   raise exception 'Empty order created a sale stock movement';
 end if;
 if (select stock_quantity from public.shop_products where id='20000000-0000-4000-8000-000000000001') <> 1 then
   raise exception 'Empty order deducted physical stock';
 end if;
end $empty_order_guard$;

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

-- Checkout Edge Function calls the exposed public RPC through PostgREST.
-- The wrapper must remain invoker-only and callable only by service_role.
do $checkout_rate_limit_contract$
begin
 if to_regprocedure('public.shop_checkout_rate_limit(text)') is null then
   raise exception 'Public checkout rate-limit RPC wrapper is missing';
 end if;
 if (select prosecdef from pg_proc where oid='public.shop_checkout_rate_limit(text)'::regprocedure) then
   raise exception 'Checkout rate-limit wrapper must be SECURITY INVOKER';
 end if;
 if has_function_privilege('anon','public.shop_checkout_rate_limit(text)','EXECUTE') then
   raise exception 'anon can invoke checkout rate-limit wrapper';
 end if;
 if has_function_privilege('authenticated','public.shop_checkout_rate_limit(text)','EXECUTE') then
   raise exception 'authenticated can invoke checkout rate-limit wrapper';
 end if;
 if not has_function_privilege('service_role','public.shop_checkout_rate_limit(text)','EXECUTE') then
   raise exception 'service_role cannot invoke checkout rate-limit wrapper';
 end if;
end $checkout_rate_limit_contract$;

set role service_role;
do $checkout_rate_limit_call$
declare v_allowed boolean;
begin
 v_allowed := public.shop_checkout_rate_limit(repeat('a',64));
 if v_allowed is distinct from true then
   raise exception 'Service-role checkout rate-limit RPC call did not succeed';
 end if;
end $checkout_rate_limit_call$;
reset role;
