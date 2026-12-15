\set ON_ERROR_STOP on

-- Create an application as the existing creator account; approval is separate.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
insert into public.marketplace_creators(user_id,display_name,store_slug,bio)
values('10000000-0000-4000-8000-000000000002','CI Founding Creator','ci-founding-creator','Creator integration fixture');

-- A chairman approves the creator and the trigger provisions a referral code.
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
update public.marketplace_creators
set status='approved',approved_at=now(),approved_by='10000000-0000-4000-8000-000000000004'
where store_slug='ci-founding-creator';
select public.marketplace_set_creator_share_rate(0.20);
reset role;

do $$
begin
 if not exists(select 1 from public.marketplace_referral_codes r join public.marketplace_creators c on c.id=r.creator_id
               where c.store_slug='ci-founding-creator' and r.active) then
   raise exception 'Creator approval did not provision a referral code';
 end if;
 if (select creator_share_rate from public.marketplace_settings where singleton=true)<>0.20 then
   raise exception 'Authorised creator share rate was not configured';
 end if;
end $$;

-- Creator may submit a product, but the database forces it to draft/zero stock.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
insert into public.shop_products(id,name,category,price_kes,stock_quantity,active,size_options,color_options,creator_id,created_by)
select '91000000-0000-4000-8000-000000000097','Creator CI shirt','Fan Merchandise',100,99,true,
       array['Medium'],array['Blue'],id,'10000000-0000-4000-8000-000000000002'
from public.marketplace_creators where store_slug='ci-founding-creator';
reset role;

do $$
begin
 if (select stock_quantity from public.shop_products where id='91000000-0000-4000-8000-000000000097')<>0
 or (select active from public.shop_products where id='91000000-0000-4000-8000-000000000097') then
   raise exception 'Creator was able to publish or allocate stock at product creation';
 end if;
end $$;

-- Only an authorised shop manager publishes and allocates the exact variant.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
update public.shop_products set active=true where id='91000000-0000-4000-8000-000000000097';
insert into public.shop_product_variants(product_id,size,color,stock_quantity,active)
values('91000000-0000-4000-8000-000000000097','Medium','Blue',5,true);
reset role;

-- Place a real checkout order, attach a matching referral, and simulate verified Paystack.
select id as creator_variant_id from public.shop_product_variants
where product_id='91000000-0000-4000-8000-000000000097' limit 1 \gset
set role service_role;
select (public.shop_create_order(
 format('[{"product_id":"91000000-0000-4000-8000-000000000097","variant_id":"%s","quantity":1,"size":"Medium","color":"Blue"}]', :'creator_variant_id')::jsonb,
 'Marketplace CI Customer','marketplace-ci@example.org','0712345678','pickup',''
)->>'order_id') as creator_order_id \gset
select public.marketplace_attach_order_attribution(
 :'creator_order_id',
 (select r.code from public.marketplace_referral_codes r join public.marketplace_creators c on c.id=r.creator_id where c.store_slug='ci-founding-creator' limit 1)
);
insert into public.shop_payments(order_id,reference,amount_kes)
values(:'creator_order_id','marketplace-ci-payment',100);
select public.shop_finalize_payment('marketplace-ci-payment',10000,'KES','{"ci":true}'::jsonb);
select public.marketplace_finalize_creator_earnings('marketplace-ci-payment');
select public.marketplace_finalize_creator_earnings('marketplace-ci-payment');
reset role;

do $$
begin
 if (select count(*) from public.marketplace_creator_ledger where order_id=(select id from public.shop_orders where customer_email='marketplace-ci@example.org' order by created_at desc limit 1))<>1 then
   raise exception 'Creator earnings were not idempotent per order item';
 end if;
 if (select commission_amount_kes from public.marketplace_creator_ledger where order_id=(select id from public.shop_orders where customer_email='marketplace-ci@example.org' order by created_at desc limit 1))<>20 then
   raise exception 'Creator commission did not use the configured 20 percent snapshot';
 end if;
 if not exists(select 1 from public.shop_orders where customer_email='marketplace-ci@example.org' and attributed_creator_id is not null) then
   raise exception 'Matching creator referral was not attached to the order';
 end if;
end $$;

-- Partial payouts must not mark the full ledger line paid until all portions settle.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
select public.marketplace_creator_request_payout(10) as payout_one \gset
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
select public.marketplace_admin_review_payout(:'payout_one','approved','CI partial settlement');
select public.marketplace_admin_mark_payout_paid(:'payout_one','CI-MPESA-001','First partial settlement');
reset role;

do $$
begin
 if (select status from public.marketplace_creator_ledger where order_id=(select id from public.shop_orders where customer_email='marketplace-ci@example.org' order by created_at desc limit 1))='paid' then
   raise exception 'Partially settled creator earnings were incorrectly marked paid';
 end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
select public.marketplace_creator_request_payout(10) as payout_two \gset
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
select public.marketplace_admin_review_payout(:'payout_two','approved','CI final settlement');
select public.marketplace_admin_mark_payout_paid(:'payout_two','CI-MPESA-002','Final partial settlement');
reset role;

do $$
begin
 if (select status from public.marketplace_creator_ledger where order_id=(select id from public.shop_orders where customer_email='marketplace-ci@example.org' order by created_at desc limit 1))<>'paid' then
   raise exception 'Fully settled creator earnings were not marked paid';
 end if;
 if (select count(*) from public.marketplace_payout_events where to_status='paid')<>2 then
   raise exception 'Payout settlement audit events are missing';
 end if;
end $$;
