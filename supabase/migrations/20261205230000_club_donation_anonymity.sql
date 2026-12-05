begin;

alter table public.club_donations
  add column if not exists is_anonymous boolean not null default false;

comment on column public.club_donations.is_anonymous is
  'When true, the donor name is not collected or shown publicly; payment contact details remain private for reconciliation.';

commit;
