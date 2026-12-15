\set ON_ERROR_STOP on
do $$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists auth;
create schema if not exists private;
create schema if not exists storage;
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null
);
create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table private.test_club_roles (
  user_id uuid not null references auth.users(id),
  role_key text not null,
  active boolean not null default true
);
create or replace function private.current_club_roles()
returns text[] language sql stable security definer set search_path=''
as $$
  select coalesce(array_agg(role_key), array[]::text[])
  from private.test_club_roles
  where user_id=auth.uid() and active
$$;

-- Production separates Platform Admin status from club role assignments.
-- The application exposes Platform Admin as the Admin navigation capability;
-- it is not a role_key in private.role_assignments.
create table private.platform_admins (
  user_id uuid primary key references auth.users(id),
  active boolean not null default true
);
create table private.account_access (
  user_id uuid primary key references auth.users(id),
  status text not null
);
create or replace function private.is_active_platform_admin(_user_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select _user_id is not null and exists (
    select 1 from private.platform_admins pa
    join auth.users u on u.id=pa.user_id
    join private.account_access aa on aa.user_id=pa.user_id
    where pa.user_id=_user_id and pa.active
      and u.email_confirmed_at is not null and aa.status='approved'
  )
$$;

grant usage on schema auth, private to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

insert into auth.users(id,email_confirmed_at) values
 ('10000000-0000-4000-8000-000000000001',now()),
 ('10000000-0000-4000-8000-000000000002',now()),
 ('10000000-0000-4000-8000-000000000003',now()),
 ('10000000-0000-4000-8000-000000000004',now())
on conflict do nothing;
insert into private.platform_admins(user_id,active) values
 ('10000000-0000-4000-8000-000000000001',true),
 ('10000000-0000-4000-8000-000000000004',true)
on conflict do nothing;
insert into private.account_access(user_id,status)
select id,'approved' from auth.users
on conflict do nothing;
insert into private.test_club_roles(user_id,role_key) values
 ('10000000-0000-4000-8000-000000000002','chairman'),
 ('10000000-0000-4000-8000-000000000003','treasurer'),
 ('10000000-0000-4000-8000-000000000004','chairman')
on conflict do nothing;
