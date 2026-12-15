begin;
-- Creator product access must never let a seller publish or allocate stock.
create or replace function private.marketplace_guard_creator_product()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_is_manager boolean;
begin
 v_is_manager:=coalesce(private.shop_can_manage(),false);
 if tg_op='INSERT' then
   if new.creator_id is not null and not v_is_manager then
     if not exists(select 1 from public.marketplace_creators c where c.id=new.creator_id and c.user_id=auth.uid() and c.status='approved') then
       raise exception 'Approved creator ownership required';
     end if;
     new.active:=false;
     new.stock_quantity:=0;
     new.created_by:=auth.uid();
   end if;
 else
   if old.creator_id is not null and not v_is_manager then
     if old.creator_id is distinct from new.creator_id or old.created_by is distinct from new.created_by then
       raise exception 'Creator product ownership is immutable';
     end if;
     if old.active is distinct from new.active or old.stock_quantity is distinct from new.stock_quantity then
       raise exception 'Only a shop manager can publish products or allocate stock';
     end if;
   end if;
 end if;
 return new;
end $$;
revoke all on function private.marketplace_guard_creator_product() from public,anon,authenticated;
drop trigger if exists marketplace_guard_creator_product on public.shop_products;
create trigger marketplace_guard_creator_product before insert or update on public.shop_products
for each row execute function private.marketplace_guard_creator_product();
notify pgrst,'reload schema';
commit;
