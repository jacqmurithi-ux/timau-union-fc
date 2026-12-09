begin;

-- Keep payment state separate from the operational fulfilment workflow.
alter table public.shop_orders
  add column if not exists fulfillment_status text not null default 'awaiting_processing',
  add column if not exists fulfillment_updated_at timestamptz,
  add column if not exists completed_at timestamptz;

alter table public.shop_orders drop constraint if exists shop_orders_fulfillment_status_check;
alter table public.shop_orders add constraint shop_orders_fulfillment_status_check
  check (fulfillment_status in ('awaiting_processing','processing','ready_for_pickup','dispatched','completed'));

update public.shop_orders
set fulfillment_status = case
  when status = 'fulfilled' then 'completed'
  when status = 'paid' then 'awaiting_processing'
  else fulfillment_status
end
where status in ('paid','fulfilled');

create table if not exists public.shop_fulfillment_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders(id) on delete restrict,
  previous_status text not null,
  new_status text not null,
  note text not null default '',
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (previous_status in ('awaiting_processing','processing','ready_for_pickup','dispatched','completed')),
  check (new_status in ('awaiting_processing','processing','ready_for_pickup','dispatched','completed')),
  check (length(note) <= 500)
);
create index if not exists shop_fulfillment_events_order_time_idx
  on public.shop_fulfillment_events(order_id, created_at desc);
alter table public.shop_fulfillment_events enable row level security;
drop policy if exists shop_fulfillment_events_manager_read on public.shop_fulfillment_events;
create policy shop_fulfillment_events_manager_read on public.shop_fulfillment_events
  for select to authenticated using (private.shop_can_manage());
revoke all on public.shop_fulfillment_events from anon, authenticated;
grant select on public.shop_fulfillment_events to authenticated;

create or replace function private.shop_fulfillment_events_immutable()
returns trigger language plpgsql set search_path=''
as $$ begin raise exception 'Fulfilment history is immutable'; end $$;
revoke all on function private.shop_fulfillment_events_immutable() from public, anon, authenticated;
drop trigger if exists shop_fulfillment_events_no_change on public.shop_fulfillment_events;
create trigger shop_fulfillment_events_no_change before update or delete on public.shop_fulfillment_events
  for each row execute function private.shop_fulfillment_events_immutable();
revoke insert, update, delete, truncate on public.shop_fulfillment_events from public, anon, authenticated, service_role;

create or replace function public.shop_update_fulfillment(_order_id uuid, _new_status text, _note text default '')
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_order public.shop_orders%rowtype;
  v_allowed boolean := false;
begin
  if not private.shop_can_manage() then raise exception 'Only active Admin and Chairman roles can update fulfilment'; end if;
  if _new_status not in ('processing','ready_for_pickup','dispatched','completed') then raise exception 'Invalid fulfilment status'; end if;
  if length(coalesce(_note,'')) > 500 then raise exception 'Fulfilment note is too long'; end if;
  select * into v_order from public.shop_orders where id=_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status not in ('paid','fulfilled') then raise exception 'Only payment-confirmed orders can be processed'; end if;
  if v_order.fulfillment_status='awaiting_processing' and _new_status='processing' then v_allowed:=true; end if;
  if v_order.fulfillment_status='processing' and _new_status in ('ready_for_pickup','dispatched') then
    if (v_order.fulfillment='pickup' and _new_status='ready_for_pickup') or (v_order.fulfillment='delivery' and _new_status='dispatched') then v_allowed:=true; end if;
  end if;
  if v_order.fulfillment_status in ('ready_for_pickup','dispatched') and _new_status='completed' then v_allowed:=true; end if;
  if not v_allowed then raise exception 'That fulfilment transition is not allowed for this order'; end if;
  update public.shop_orders set
    fulfillment_status=_new_status,
    fulfillment_updated_at=now(),
    completed_at=case when _new_status='completed' then now() else completed_at end,
    status=case when _new_status='completed' then 'fulfilled' else status end
  where id=_order_id;
  insert into public.shop_fulfillment_events(order_id,previous_status,new_status,note,actor_id)
  values(_order_id,v_order.fulfillment_status,_new_status,btrim(coalesce(_note,'')),auth.uid());
  return jsonb_build_object('order_id',_order_id,'fulfillment_status',_new_status);
end $$;
revoke all on function public.shop_update_fulfillment(uuid,text,text) from public, anon;
grant execute on function public.shop_update_fulfillment(uuid,text,text) to authenticated;

commit;
