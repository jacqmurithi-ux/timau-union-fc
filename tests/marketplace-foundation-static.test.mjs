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
