create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text unique,
  username text,
  role text not null check (role in ('farmer', 'customer')),
  role_setup_required boolean not null default false,
  municipality text not null default 'Agusan del Norte',
  phone text,
  avatar_url text,
  created_at timestamptz not null default now()
);

alter table public.users
  add column if not exists role_setup_required boolean not null default false;
alter table public.users
  add column if not exists avatar_url text;
alter table public.users
  add column if not exists username text;
alter table public.users
  alter column email drop not null;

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

  insert into public.users (id, full_name, email, username, role, role_setup_required, municipality, phone)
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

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

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
after update of email on auth.users
for each row execute function public.sync_auth_user_email();

insert into public.users (id, full_name, email, username, role, municipality, phone)
select
  auth_user.id,
  coalesce(auth_user.raw_user_meta_data->>'full_name', auth_user.raw_user_meta_data->>'name', auth_user.email, 'Intervia user'),
  case
    when nullif(btrim(auth_user.raw_user_meta_data->>'username'), '') is not null then null
    else lower(auth_user.email)
  end,
  nullif(lower(btrim(auth_user.raw_user_meta_data->>'username')), ''),
  case
    when auth_user.raw_user_meta_data->>'role' in ('farmer', 'customer')
      then auth_user.raw_user_meta_data->>'role'
    else 'customer'
  end,
  coalesce(auth_user.raw_user_meta_data->>'municipality', 'Agusan del Norte'),
  nullif(auth_user.raw_user_meta_data->>'phone', '')
from auth.users auth_user
on conflict (id) do nothing;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  farmer_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  category text not null,
  price_per_unit numeric(12, 2) not null check (price_per_unit >= 0),
  unit text not null,
  stock_quantity integer not null check (stock_quantity >= 0),
  image_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  checkout_id uuid not null default gen_random_uuid(),
  customer_id uuid not null references public.users(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  product_name text not null,
  quantity_ordered integer not null check (quantity_ordered > 0),
  product_price numeric(12, 2) not null check (product_price >= 0),
  total_amount numeric(12, 2) not null check (total_amount >= 0),
  delivery_info jsonb not null default '{}'::jsonb,
  status text not null default 'Pending'
    check (status in ('Pending', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.orders
  add column if not exists checkout_id uuid not null default gen_random_uuid();

create table if not exists public.order_notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  event_type text not null,
  status text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists products_farmer_id_idx on public.products (farmer_id);
create unique index if not exists users_username_ci_unique_idx
  on public.users (lower(username))
  where username is not null;
create index if not exists products_category_idx on public.products (category);
create index if not exists cart_items_user_id_idx on public.cart_items (user_id);
create index if not exists orders_customer_id_created_at_idx on public.orders (customer_id, created_at desc);
create index if not exists orders_product_id_created_at_idx on public.orders (product_id, created_at desc);
create index if not exists orders_checkout_id_idx on public.orders (checkout_id);
create index if not exists order_notifications_order_id_idx on public.order_notifications (order_id, created_at desc);
create unique index if not exists order_notifications_event_unique
  on public.order_notifications (order_id, event_type, status);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

alter table public.users enable row level security;
alter table public.products enable row level security;
alter table public.cart_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_notifications enable row level security;

revoke all on public.users, public.products, public.cart_items, public.orders, public.order_notifications
  from anon, authenticated;

grant select on public.products, public.orders to authenticated;

drop policy if exists products_authenticated_read on public.products;
create policy products_authenticated_read on public.products
  for select to authenticated using (true);

drop policy if exists orders_owner_read on public.orders;
create policy orders_owner_read on public.orders
  for select to authenticated
  using (
    customer_id = (select auth.uid())
    or exists (
      select 1 from public.products product
      where product.id = orders.product_id and product.farmer_id = (select auth.uid())
    )
  );

create or replace function public.add_cart_item(p_user_id uuid, p_product_id uuid, p_quantity integer)
returns public.cart_items
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_stock integer;
  v_item public.cart_items;
begin
  if p_quantity < 1 then
    raise exception 'Quantity must be at least one';
  end if;

  select stock_quantity into v_stock
  from public.products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Product not found';
  end if;

  insert into public.cart_items (user_id, product_id, quantity)
  values (p_user_id, p_product_id, p_quantity)
  on conflict (user_id, product_id)
  do update set quantity = public.cart_items.quantity + excluded.quantity
  returning * into v_item;

  if v_item.quantity > v_stock then
    raise exception 'Requested quantity exceeds available stock';
  end if;

  return v_item;
end;
$$;

create or replace function public.create_orders(
  p_customer_id uuid,
  p_items jsonb,
  p_delivery_info jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_item jsonb;
  v_product public.products;
  v_order public.orders;
  v_quantity integer;
  v_total numeric(12, 2);
  v_checkout_id uuid := gen_random_uuid();
  v_orders jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one order item is required';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item->>'quantity_ordered')::integer;
    if v_quantity < 1 then
      raise exception 'Quantity must be at least one';
    end if;

    select * into v_product
    from public.products
    where id = (v_item->>'product_id')::uuid
    for update;

    if not found then
      raise exception 'Product not found';
    end if;
    if v_product.stock_quantity < v_quantity then
      raise exception 'Insufficient stock for %', v_product.name;
    end if;
    if v_product.name <> (v_item->>'product_name')
      or v_product.price_per_unit <> (v_item->>'product_price')::numeric then
      raise exception 'Product details changed; refresh the cart and try again';
    end if;

    v_total := round(v_product.price_per_unit * v_quantity, 2);
    if v_total <> (v_item->>'total_amount')::numeric then
      raise exception 'Order total does not match the current product price';
    end if;

    update public.products
    set stock_quantity = stock_quantity - v_quantity
    where id = v_product.id;

    insert into public.orders (
      checkout_id, customer_id, product_id, product_name, quantity_ordered,
      product_price, total_amount, delivery_info
    ) values (
      v_checkout_id, p_customer_id, v_product.id, v_product.name, v_quantity,
      v_product.price_per_unit, v_total, coalesce(p_delivery_info, '{}'::jsonb)
    ) returning * into v_order;

    delete from public.cart_items
    where user_id = p_customer_id and product_id = v_product.id;

    v_orders := v_orders || jsonb_build_array(jsonb_build_object(
      'checkoutId', v_checkout_id,
      'orderId', v_order.id,
      'orderDetails', to_jsonb(v_order)
    ));
  end loop;

  return v_orders;
end;
$$;

create or replace function public.update_order_status(
  p_order_id uuid,
  p_farmer_id uuid,
  p_status text
)
returns public.orders
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders;
  v_message text;
begin
  if p_status is null or p_status not in ('Pending', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled') then
    raise exception 'Invalid order status';
  end if;

  select o.* into v_order
  from public.orders o
  join public.products p on p.id = o.product_id
  where o.id = p_order_id and p.farmer_id = p_farmer_id
  for update of o;

  if not found then
    raise exception 'Order not found for this farmer';
  end if;

  if not (
    (v_order.status = 'Pending' and p_status in ('Confirmed', 'Cancelled'))
    or (v_order.status = 'Confirmed' and p_status in ('Out for Delivery', 'Cancelled'))
    or (v_order.status = 'Out for Delivery' and p_status in ('Delivered', 'Cancelled'))
  ) then
    raise exception 'Order cannot move from % to %', v_order.status, p_status;
  end if;

  if p_status = 'Cancelled' then
    update public.products
    set stock_quantity = stock_quantity + v_order.quantity_ordered
    where id = v_order.product_id;
  end if;

  update public.orders
  set status = p_status
  where id = v_order.id
  returning * into v_order;

  v_message := 'Order status updated to ' || p_status;
  insert into public.order_notifications (order_id, event_type, status, message)
  values (v_order.id, 'status_changed', p_status, v_message)
  on conflict (order_id, event_type, status) do nothing;

  return v_order;
end;
$$;

revoke all on function public.add_cart_item(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.create_orders(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.update_order_status(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.add_cart_item(uuid, uuid, integer) to service_role;
grant execute on function public.create_orders(uuid, jsonb, jsonb) to service_role;
grant execute on function public.update_order_status(uuid, uuid, text) to service_role;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'orders'
  ) then
    execute 'alter publication supabase_realtime add table public.orders';
  end if;
end;
$$;

-- Optional catalog seed. Register all three demo farmers first; listings are split
-- evenly between their real accounts and this block is safe to rerun.
do $$
declare
  v_farmer_ids uuid[];
begin
  select array_agg(profile.id order by demo.farmer_number)
  into v_farmer_ids
  from (values
    (1, 'testfarmer1'),
    (2, 'testfarmer2'),
    (3, 'testfarmer3')
  ) as demo(farmer_number, username)
  left join public.users profile
    on lower(profile.username) = demo.username
    and profile.role = 'farmer';

  if v_farmer_ids[1] is null or v_farmer_ids[2] is null or v_farmer_ids[3] is null then
    raise notice 'Register all three testfarmer accounts as farmer users before running the sample catalog seed.';
  else
    insert into public.products (farmer_id, name, category, price_per_unit, unit, stock_quantity, image_url)
    select v_farmer_ids[seed.farmer_number], seed.name, seed.category, seed.price, seed.unit, seed.stock, seed.image
    from (values
      (1, 'Carabao Mango', 'Fruit', 140.00::numeric, 'kg', 80, 'images/Mango.jpg'),
      (1, 'Bitter Gourd (Ampalaya)', 'Vegetable', 55.00::numeric, 'kg', 45, 'images/ampalaya.png'),
      (1, 'String Beans (Batong)', 'Vegetable', 30.00::numeric, 'bundle', 35, 'images/batong.webp'),
      (1, 'Fresh Calamansi', 'Fruit', 60.00::numeric, 'kg', 70, 'images/calamansi.webp'),
      (1, 'Carrots', 'Vegetable', 75.00::numeric, 'kg', 40, 'images/carrot.jpg'),
      (2, 'Fresh Ginger', 'Spice', 90.00::numeric, 'kg', 55, 'images/ginger2.jpg'),
      (2, 'Grapes', 'Fruit', 50.00::numeric, 'kg', 20, 'images/grapes.jpg'),
      (2, 'Siling Labuyo', 'Spice', 150.00::numeric, 'kg', 25, 'images/laboyo.jpg'),
      (2, 'Native Ginger (Luya)', 'Spice', 90.00::numeric, 'kg', 55, 'images/luya.webp'),
      (2, 'Okra', 'Vegetable', 40.00::numeric, 'kg', 45, 'images/okra.jpg'),
      (3, 'Native Papaya', 'Fruit', 35.00::numeric, 'kg', 60, 'images/papaya.jpg'),
      (3, 'Banana (Saba)', 'Fruit', 45.00::numeric, 'bundle', 30, 'images/saba.webp'),
      (3, 'Red Onions (Sibuyas)', 'Vegetable', 180.00::numeric, 'kg', 30, 'images/sibuyas.jpg'),
      (3, 'Sweet Potato (Kamote)', 'Vegetable', 80.00::numeric, 'kg', 50, 'images/sweet_potato.jpg'),
      (3, 'Native Eggplant (Talong)', 'Vegetable', 40.00::numeric, 'kg', 40, 'images/talong.webp')
    ) as seed(farmer_number, name, category, price, unit, stock, image)
    where not exists (
      select 1 from public.products existing
      where existing.farmer_id = v_farmer_ids[seed.farmer_number]
        and existing.name = seed.name
    );
  end if;
end;
$$;
