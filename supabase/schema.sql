-- Run this whole file once in Supabase Dashboard -> SQL Editor -> New query -> Run

create table if not exists users (
  id            bigint generated always as identity primary key,
  name          text not null,
  email         text not null,
  mobile        text not null unique,
  password_hash text not null,
  salt          text not null,
  created_at    timestamptz not null default now()
);
create unique index if not exists users_email_lower_idx on users (lower(email));

create table if not exists sessions (
  token      text primary key,
  user_id    bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists products (
  id         bigint primary key,
  brand      text not null,
  name       text not null,
  category   text not null,
  price      integer not null,
  old_price  integer not null,
  rating     numeric(2,1) not null default 0,
  reviews    integer not null default 0,
  discount   integer not null default 0,
  popularity integer not null default 0,
  is_new     boolean not null default false,
  image      text not null,
  stock      integer not null default 100
);
create index if not exists idx_products_cat on products(category);

create table if not exists cart_items (
  user_id    bigint not null references users(id) on delete cascade,
  product_id bigint not null references products(id) on delete cascade,
  quantity   integer not null check (quantity > 0),
  added_at   timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table if not exists wishlist_items (
  user_id    bigint not null references users(id) on delete cascade,
  product_id bigint not null references products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table if not exists coupons (
  code        text primary key,
  type        text not null check (type in ('percent','flat')),
  value       integer not null,
  description text,
  active      boolean not null default true
);

create table if not exists orders (
  id             text primary key,
  user_id        bigint not null references users(id),
  subtotal       integer not null,
  discount       integer not null,
  delivery       integer not null,
  total          integer not null,
  coupon_code    text,
  payment_method text not null,
  payment_detail text,
  ship_name      text not null,
  ship_mobile    text not null,
  ship_address   text not null,
  ship_city      text not null,
  ship_pincode   text not null,
  status         text not null default 'CONFIRMED',
  created_at     timestamptz not null default now()
);
create index if not exists idx_orders_user on orders(user_id, created_at);

create table if not exists order_items (
  id         bigint generated always as identity primary key,
  order_id   text not null references orders(id) on delete cascade,
  product_id bigint not null,
  brand      text not null,
  name       text not null,
  image      text not null,
  price      integer not null,
  quantity   integer not null
);
create index if not exists idx_items_order on order_items(order_id);

insert into coupons (code, type, value, description) values
  ('MYNTRA10','percent',10,'10% off your bag'),
  ('WELCOME200','flat',200,'₹200 off your bag')
on conflict (code) do nothing;

-- Security: the Node server uses the service_role key (bypasses RLS).
-- Enabling RLS with no policies blocks anyone using the public anon key.
alter table users          enable row level security;
alter table sessions       enable row level security;
alter table products       enable row level security;
alter table cart_items     enable row level security;
alter table wishlist_items enable row level security;
alter table coupons        enable row level security;
alter table orders         enable row level security;
alter table order_items    enable row level security;

-- Atomic "add to bag" (caps quantity at 10)
create or replace function add_to_cart(p_user bigint, p_product bigint, p_qty int)
returns void language sql as $$
  insert into cart_items (user_id, product_id, quantity) values (p_user, p_product, p_qty)
  on conflict (user_id, product_id)
  do update set quantity = least(10, cart_items.quantity + excluded.quantity);
$$;

-- Atomic order placement: prices are computed here from DB values, never from the browser.
create or replace function place_order(
  p_user bigint, p_coupon text, p_method text, p_detail text,
  p_name text, p_mobile text, p_address text, p_city text, p_pincode text
) returns text language plpgsql as $$
declare
  v_subtotal int; v_discount int := 0; v_delivery int; v_total int;
  v_coupon coupons%rowtype; v_id text;
begin
  select coalesce(sum(p.price * c.quantity),0) into v_subtotal
    from cart_items c join products p on p.id = c.product_id where c.user_id = p_user;
  if v_subtotal = 0 then raise exception 'EMPTY_BAG'; end if;

  if p_coupon is not null and p_coupon <> '' then
    select * into v_coupon from coupons where code = upper(trim(p_coupon)) and active;
    if found then
      if v_coupon.type = 'percent' then v_discount := round(v_subtotal * v_coupon.value / 100.0);
      else v_discount := least(v_coupon.value, v_subtotal); end if;
    end if;
  end if;

  v_delivery := case when v_subtotal >= 999 then 0 else 99 end;
  v_total := v_subtotal - v_discount + v_delivery;

  loop
    v_id := 'MYN' || lpad(floor(random()*100000000)::bigint::text, 8, '0');
    exit when not exists (select 1 from orders where id = v_id);
  end loop;

  insert into orders (id,user_id,subtotal,discount,delivery,total,coupon_code,payment_method,
                      payment_detail,ship_name,ship_mobile,ship_address,ship_city,ship_pincode)
  values (v_id,p_user,v_subtotal,v_discount,v_delivery,v_total,
          case when v_coupon.code is not null then v_coupon.code end,
          p_method,p_detail,p_name,p_mobile,p_address,p_city,p_pincode);

  insert into order_items (order_id,product_id,brand,name,image,price,quantity)
  select v_id,p.id,p.brand,p.name,p.image,p.price,c.quantity
    from cart_items c join products p on p.id = c.product_id where c.user_id = p_user;

  delete from cart_items where user_id = p_user;
  return v_id;
end $$;

-- Make sure the server's service_role can use the tables/functions (needed on newer Supabase projects)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
notify pgrst, 'reload schema';
