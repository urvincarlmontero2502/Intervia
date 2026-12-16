alter table public.users
  add column if not exists username text;

alter table public.users
  alter column email drop not null;

create unique index if not exists users_username_ci_unique_idx
  on public.users (lower(username))
  where username is not null;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := new.raw_user_meta_data->>'role';
  v_role_setup_required boolean := true;
  v_username text;
  v_profile_email text;
begin
  v_username := nullif(lower(btrim(new.raw_user_meta_data->>'username')), '');
  v_profile_email := case when v_username is not null then null else lower(new.email) end;

  if v_role is not null and v_role in ('farmer', 'customer') then
    v_role_setup_required := false;
  else
    v_role := 'customer';
  end if;

  insert into public.users (
    id, full_name, email, username, role, role_setup_required, municipality, phone
  )
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', new.email, v_username, 'Intervia user'),
    v_profile_email,
    v_username,
    v_role,
    v_role_setup_required,
    coalesce(new.raw_user_meta_data->>'municipality', 'Agusan del Norte'),
    nullif(new.raw_user_meta_data->>'phone', '')
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    username = excluded.username,
    role = excluded.role,
    role_setup_required = excluded.role_setup_required,
    municipality = excluded.municipality,
    phone = excluded.phone;

  return new;
end;
$$;

create or replace function public.sync_auth_user_email()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.email is distinct from old.email then
    update public.users
    set email = case when username is not null then null else lower(new.email) end
    where id = new.id;
  end if;
  return new;
end;
$$;
