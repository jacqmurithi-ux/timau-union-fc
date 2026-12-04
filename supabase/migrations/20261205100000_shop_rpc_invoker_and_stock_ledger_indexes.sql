begin;

-- Keep the PostgREST-facing RPCs SECURITY INVOKER. The privileged work is
-- isolated in private helpers, which independently enforce shop-manager access.
create or replace function private.shop_adjust_stock_impl(
  _product_id uuid,
  _quantity_change integer,
  _reason text
) returns integer
language plpgsql
security definer
set search_path=''
as $adjust$
declare
  v_stock integer;
begin
  if not private.shop_can_manage() then
    raise exception 'Not authorised';
  end if;
  if _quantity_change = 0 or abs(_quantity_change) > 10000 then
    raise exception 'Enter a stock change between -10000 and 10000, excluding zero';
  end if;
  if length(btrim(coalesce(_reason,''))) not between 2 and 500 then
    raise exception 'A reason is required for every stock movement';
  end if;

  perform set_config('app.shop_stock_reason',btrim(_reason),true);
  perform set_config('app.shop_stock_order_id','',true);
  update public.shop_products
    set stock_quantity=stock_quantity+_quantity_change
    where id=_product_id and stock_quantity+_quantity_change>=0
    returning stock_quantity into v_stock;
  if not found then
    raise exception 'Product not found or stock cannot become negative';
  end if;
  return v_stock;
end $adjust$;

revoke all on function private.shop_adjust_stock_impl(uuid,integer,text) from public,anon;
grant execute on function private.shop_adjust_stock_impl(uuid,integer,text) to authenticated;

create or replace function public.shop_adjust_stock(
  _product_id uuid,
  _quantity_change integer,
  _reason text
) returns integer
language sql
security invoker
set search_path=''
as $wrapper$
  select private.shop_adjust_stock_impl(_product_id,_quantity_change,_reason);
$wrapper$;

revoke all on function public.shop_adjust_stock(uuid,integer,text) from public,anon;
grant execute on function public.shop_adjust_stock(uuid,integer,text) to authenticated;


create or replace function private.shop_mark_fulfilled_impl(_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path=''
as $fulfil$
begin
  if not private.shop_can_manage() then
    raise exception 'Not authorised';
  end if;
  update public.shop_orders
    set status='fulfilled'
    where id=_order_id and status='paid';
  if not found then
    raise exception 'Only paid orders can be marked fulfilled';
  end if;
  return true;
end $fulfil$;

revoke all on function private.shop_mark_fulfilled_impl(uuid) from public,anon;
grant execute on function private.shop_mark_fulfilled_impl(uuid) to authenticated;

create or replace function public.shop_mark_fulfilled(_order_id uuid)
returns boolean
language sql
security invoker
set search_path=''
as $wrapper$
  select private.shop_mark_fulfilled_impl(_order_id);
$wrapper$;

revoke all on function public.shop_mark_fulfilled(uuid) from public,anon;
grant execute on function public.shop_mark_fulfilled(uuid) to authenticated;


-- Cover both foreign keys on the append-only stock ledger. The existing
-- product/time index serves product history; these indexes support joins and
-- actor/order lookups without changing ledger semantics.
create index if not exists shop_stock_movements_actor_id_idx
  on public.shop_stock_movements(actor_id);
create index if not exists shop_stock_movements_order_id_idx
  on public.shop_stock_movements(order_id);

commit;
