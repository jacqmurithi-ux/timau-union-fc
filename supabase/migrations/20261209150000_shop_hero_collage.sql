create table if not exists public.shop_hero_collages (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Christmas at Timau' check (char_length(title) between 1 and 120),
  eyebrow text not null default 'BACK THE BADGE · OFFICIAL CLUB STORE' check (char_length(eyebrow) between 1 and 120),
  headline text not null default 'WEAR THE BADGE. BACK THE TEAM.' check (char_length(headline) between 1 and 180),
  description text not null default 'Show your colours with official Timau Union FC merchandise. Every purchase helps build the future of our club and community.' check (char_length(description) <= 500),
  button_label text not null default 'Explore merchandise' check (char_length(button_label) between 1 and 60),
  images jsonb not null default '[]'::jsonb check (jsonb_typeof(images) = 'array' and jsonb_array_length(images) between 1 and 6),
  active boolean not null default false,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.shop_hero_collages enable row level security;
drop policy if exists shop_hero_collages_public_active_read on public.shop_hero_collages;
create policy shop_hero_collages_public_active_read on public.shop_hero_collages
for select to anon, authenticated using (active = true);
drop policy if exists shop_hero_collages_manager_all on public.shop_hero_collages;
create policy shop_hero_collages_manager_all on public.shop_hero_collages
for all to authenticated using (private.shop_can_manage()) with check (private.shop_can_manage());
grant select on public.shop_hero_collages to anon, authenticated;
grant insert, update, delete on public.shop_hero_collages to authenticated;
