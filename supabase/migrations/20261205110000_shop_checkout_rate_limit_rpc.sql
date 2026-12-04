begin;

-- PostgREST resolves admin.rpc() against the exposed public schema.
-- Keep the implementation and rate-limit state private; expose only a
-- service-role-only SECURITY INVOKER forwarding function.
create or replace function public.shop_checkout_rate_limit(_ip_hash text)
returns boolean
language sql
security invoker
set search_path = ''
as $function$
  select private.shop_checkout_rate_limit(_ip_hash);
$function$;

revoke all on function public.shop_checkout_rate_limit(text) from public, anon, authenticated;
grant execute on function public.shop_checkout_rate_limit(text) to service_role;

-- Make the new public RPC visible to PostgREST without exposing its private
-- implementation or granting browser roles permission to call it.
notify pgrst, 'reload schema';

commit;
