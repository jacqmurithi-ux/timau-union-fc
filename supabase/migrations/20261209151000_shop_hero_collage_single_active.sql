create unique index if not exists shop_hero_collages_single_active_idx
on public.shop_hero_collages ((active))
where active = true;