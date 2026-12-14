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
