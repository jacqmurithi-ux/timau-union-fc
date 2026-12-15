import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const sql=readFileSync(new URL("../supabase/migrations/20261215090000_kreative_pod_marketplace_foundation.sql",import.meta.url),"utf8");
const required=[
 "create table if not exists public.marketplace_creators",
 "create table if not exists public.marketplace_referral_codes",
 "create table if not exists public.marketplace_creator_ledger",
 "create table if not exists public.marketplace_payouts",
 "create table if not exists public.marketplace_product_reviews",
 "add column if not exists creator_id",
 "add column if not exists attributed_creator_id",
 "marketplace_guard_creator_profile",
 "marketplace_attach_order_attribution",
 "grant execute on function public.marketplace_attach_order_attribution(uuid,text) to service_role"
];
for(const fragment of required) assert.ok(sql.toLowerCase().includes(fragment.toLowerCase()),"Missing migration requirement: "+fragment);
for(const forbidden of ["drop table public.shop_","truncate public.shop_","delete from public.shop_","drop function public.shop_create_order","drop function public.shop_finalize_payment"])
 assert.ok(!sql.toLowerCase().includes(forbidden),"Unsafe existing-shop mutation detected: "+forbidden);
assert.match(sql,/status\s*:=\s*'pending'/i);
assert.match(sql,/revoke all on function public\.marketplace_attach_order_attribution\(uuid,text\) from public,anon,authenticated/i);
console.log("Marketplace migration static safety checks passed. This is not a substitute for disposable-Postgres integration tests.");

const salesSql=readFileSync(new URL("../supabase/migrations/20261215110000_kreative_pod_creator_sales_ledger.sql",import.meta.url),"utf8").toLowerCase();
const edge=readFileSync(new URL("../supabase/functions/club-shop/index.ts",import.meta.url),"utf8");
for(const fragment of [
 "create table if not exists public.marketplace_settings",
 "creator_share_rate",
 "before insert on public.shop_order_items",
 "new.creator_id:=v_creator",
 "marketplace_finalize_creator_earnings",
 "on conflict(order_item_id) do nothing",
 "from public.shop_payments where reference=_reference and status='success' and verified_at is not null",
 "grant execute on function public.marketplace_finalize_creator_earnings(text) to service_role"
]) assert.ok(salesSql.includes(fragment.toLowerCase()),"Missing creator sales invariant: "+fragment);
assert.ok(edge.includes('admin.rpc("marketplace_attach_order_attribution"'),"Checkout must attach the referral code server-side");
assert.ok(edge.includes('admin.rpc("marketplace_finalize_creator_earnings"'),"Verified payment path must finalize creator earnings");
assert.ok(edge.indexOf('if (finalizeError) throw finalizeError;') < edge.indexOf('admin.rpc("marketplace_finalize_creator_earnings"'),"Earnings must follow the existing Paystack finalizer");
console.log("Creator referral and verified-payment ledger static checks passed. Disposable database and Paystack integration tests are still required.");

assert.ok(salesSql.includes("marketplace_issue_referral_code"),"Approval must issue a referral code");
assert.ok(salesSql.includes("marketplace_set_creator_share_rate"),"Admin must configure creator share explicitly");
assert.ok(salesSql.includes("after update of status on public.marketplace_creators"),"Referral code must issue on approval transition");
assert.ok(salesSql.includes("if v_rate is null"),"Creator products must not sell before share rate configuration");

const shopJs=readFileSync(new URL("../js/shop.js",import.meta.url),"utf8");
assert.ok(shopJs.includes('get("ref")'),"Shared shop URL must capture the referral code");
assert.ok(shopJs.includes("referral_code:REFERRAL_CODE"),"Customer checkout must send referral code to the trusted Edge Function");

const payoutSql=readFileSync(new URL("../supabase/migrations/20261215130000_kreative_pod_payout_reconciliation.sql",import.meta.url),"utf8");
for(const fragment of [
 "marketplace_payout_allocations",
 "marketplace_payout_events",
 "marketplace_creator_request_payout",
 "marketplace_admin_review_payout",
 "marketplace_admin_mark_payout_paid",
 "allocated_amount_kes",
 "payout allocation total does not match approved payout amount",
 "revoke all on function public.marketplace_admin_mark_payout_paid(uuid,text,text) from public,anon"
]) assert.ok(payoutSql.toLowerCase().includes(fragment.toLowerCase()),"Missing payout reconciliation invariant: "+fragment);
assert.ok(!payoutSql.includes("\\n"),"Payout migration must not contain escaped newline literals");
assert.equal((salesSql.match(/as \$\$/g)||[]).length,(salesSql.match(/end \$\$;/g)||[]).length,"Creator sales migration function dollar delimiters must be balanced");
const studio=readFileSync(new URL("../creator-studio.js",import.meta.url),"utf8");
const storefront=readFileSync(new URL("../creator-store.js",import.meta.url),"utf8");
const adminPayout=readFileSync(new URL("../creator-payout-admin.js",import.meta.url),"utf8");
assert.ok(studio.includes("marketplace_creator_request_payout"),"Creator Studio must support payout requests");
assert.ok(studio.includes("marketplace_creator_ledger"),"Creator Studio must show earnings");
assert.ok(studio.includes("shop-product-images"),"Creator Studio must upload product media");
assert.ok(storefront.includes("marketplace_creators"),"Public creator store must load approved creator profile");
assert.ok(storefront.includes("&ref="),"Product links must carry creator referral attribution");
assert.ok(adminPayout.includes("marketplace_admin_review_payout"),"Admin UI must review payouts");
assert.ok(adminPayout.includes("marketplace_admin_mark_payout_paid"),"Admin UI must reconcile payout settlements");

const productGuard=readFileSync(new URL("../supabase/migrations/20261215150000_kreative_pod_creator_product_guard.sql",import.meta.url),"utf8").toLowerCase();
assert.ok(productGuard.includes("new.active:=false"),"Creator product inserts must remain unpublished");
assert.ok(productGuard.includes("new.stock_quantity:=0"),"Creators cannot allocate stock directly");
assert.ok(productGuard.includes("only a shop manager can publish products or allocate stock"),"Creator product updates cannot bypass manager stock/publish controls");

const variantSql=readFileSync(new URL("../supabase/migrations/20261215170000_shop_variant_inventory_checkout.sql",import.meta.url),"utf8");
for(const fragment of [
 "create table if not exists public.shop_product_variants",
 "unique(product_id,size,color)",
 "add column if not exists variant_id uuid",
 "create table if not exists public.shop_variant_stock_movements",
 "public.shop_adjust_variant_stock",
 "This product requires an allocated size and colour variant",
 "where oi.variant_id=v_variant.id",
 "where oi.variant_id=v_item.variant_id",
 "update public.shop_product_variants set stock_quantity=stock_quantity-v_item.quantity",
 "public.shop_finalize_payment"
]) assert.ok(variantSql.toLowerCase().includes(fragment.toLowerCase()),"Missing variant inventory invariant: "+fragment);
assert.ok(!variantSql.toLowerCase().includes("update public.shop_products set stock_quantity=0"),"Variant migration must preserve aggregate stock as unallocated");
assert.ok(variantSql.includes("o.status='pending_payment' and o.reservation_expires_at>now()"),"Variant reservations must count only live pending checkouts");
assert.ok(shopJs.includes('from("shop_product_variants")'),"Storefront must load allocated variant inventory");
assert.ok(shopJs.includes("variant_id:item.variant_id||undefined"),"Checkout must submit selected variant identity");
assert.ok(shopJs.includes("data-variant-size")&&shopJs.includes("data-variant-color"),"Customer UI must capture size and colour");
assert.ok(shopJs.includes("v.variant_id===(item.variant_id||null)"),"Cart quantity checks must be scoped to the same variant");
console.log("Variant inventory static checks passed. Live PostgreSQL concurrency and Paystack integration tests remain required.");
