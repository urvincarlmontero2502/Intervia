alter table public.users
  add column if not exists role_setup_required boolean not null default false;
