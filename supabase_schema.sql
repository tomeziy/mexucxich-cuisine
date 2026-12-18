-- ==============================================================================
-- MEXUCXICH CUISINE - SUPABASE SCHEMA, AUTH USERS & RLS (ADR-0025)
-- Cài đặt 1 lần duy nhất trong Supabase -> SQL Editor -> Run
-- ==============================================================================

-- 1. BẢNG SẢN PHẨM & KHO HÀNG (PRODUCTS)
create table if not exists products (
  id text primary key,
  name text not null,
  category text default 'Đồ tự làm',
  unit text default 'Gói',
  price numeric default 0,
  cost numeric default 0,
  stock numeric default 0,
  image text default '🌭',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2. BẢNG KHÁCH HÀNG & CÔNG NỢ (CUSTOMERS)
create table if not exists customers (
  id text primary key,
  name text not null,
  phone text default '',
  phone2 text,
  address text default '',
  extra_addresses jsonb default '[]'::jsonb,
  debt numeric default 0,
  total_spent numeric default 0,
  order_count integer default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 3. BẢNG ĐƠN HÀNG (ORDERS)
create table if not exists orders (
  id text primary key,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  customer_id text,
  customer_name text,
  customer_phone text,
  customer_address text,
  order_type text default 'direct',
  status text default 'completed',
  items jsonb default '[]'::jsonb,
  subtotal numeric default 0,
  discount_type text default 'cash',
  discount_value numeric default 0,
  discount_amount numeric default 0,
  shipping_fee numeric default 0,
  shipping_note text default '',
  total numeric default 0,
  payment_method text default 'cash',
  cash_given numeric default 0,
  change numeric default 0,
  paid_amount numeric default 0,
  debt_amount numeric default 0
);

-- 4. BẢNG LỊCH SỬ THU NỢ (DEBT_PAYMENTS)
create table if not exists debt_payments (
  id text primary key,
  customer_id text,
  customer_name text,
  amount numeric default 0,
  payment_method text default 'cash',
  note text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 5. BẢNG CÀI ĐẶT CỬA HÀNG & MẪU IN (STORE_SETTINGS)
create table if not exists store_settings (
  id text primary key default 'default_settings',
  data jsonb not null,
  updated_at timestamptz default now()
);

-- Tương thích ngược cột mới
alter table customers add column if not exists extra_addresses jsonb default '[]'::jsonb;
alter table customers add column if not exists phone2 text;
alter table products add column if not exists updated_at timestamptz default now();
alter table customers add column if not exists updated_at timestamptz default now();
alter table orders add column if not exists updated_at timestamptz default now();
alter table debt_payments add column if not exists updated_at timestamptz default now();
alter table store_settings add column if not exists updated_at timestamptz default now();
notify pgrst, 'reload schema';

-- 6. HÀM ĐIỀU CHỈNH TỒN KHO NGUYÊN TỬ (ATOMIC STOCK ADJUSTMENT - ADR-0008)
create or replace function adjust_product_stock(p_id text, p_delta numeric)
returns numeric
language plpgsql
security definer
as $$
declare
  v_new_stock numeric;
begin
  update products
  set stock = greatest(0, coalesce(stock, 0) + p_delta),
      updated_at = now()
  where id = p_id
  returning stock into v_new_stock;

  return v_new_stock;
end;
$$;

grant execute on function adjust_product_stock(p_id text, p_delta numeric) to authenticated, service_role;

-- 7. TẠO SẴN 2 TÀI KHOẢN SUPABASE AUTH (ĐÃ XÁC NHẬN SẴN EMAIL, CHỈ CHẠY KHI CHƯA CÓ USER)
--    Lưu ý: Nếu chạy trên database mới tinh, đổi 'CHANGE_ME_...' thành mật khẩu mạnh trước khi Run.
create extension if not exists pgcrypto;

do $$
declare
  v_owner_id uuid;
  v_admin_id uuid;
begin
  select id into v_owner_id from auth.users where email = 'mexucxich@mexucxich.pos' limit 1;
  if v_owner_id is null then
    v_owner_id := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', v_owner_id, 'authenticated', 'authenticated',
      'mexucxich@mexucxich.pos', crypt('CHANGE_ME_OWNER_PASSWORD', gen_salt('bf')),
      now(), '{"provider":"email","providers":["email"],"role":"owner"}'::jsonb,
      '{"username":"mexucxich","displayName":"Hoàng Minh Hằng"}'::jsonb,
      now(), now(), '', '', '', ''
    );
    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), v_owner_id,
      jsonb_build_object('sub', v_owner_id::text, 'email', 'mexucxich@mexucxich.pos'),
      'email', v_owner_id::text, now(), now(), now()
    );
  end if;

  select id into v_admin_id from auth.users where email = 'admin@mexucxich.pos' limit 1;
  if v_admin_id is null then
    v_admin_id := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', v_admin_id, 'authenticated', 'authenticated',
      'admin@mexucxich.pos', crypt('CHANGE_ME_ADMIN_PASSWORD', gen_salt('bf')),
      now(), '{"provider":"email","providers":["email"],"role":"admin"}'::jsonb,
      '{"username":"admin","displayName":"Admin"}'::jsonb,
      now(), now(), '', '', '', ''
    );
    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), v_admin_id,
      jsonb_build_object('sub', v_admin_id::text, 'email', 'admin@mexucxich.pos'),
      'email', v_admin_id::text, now(), now(), now()
    );
  end if;
end $$;

-- 8. KHÓA BẢO MẬT DATABASE (CHỈ CHO PHÉP TÀI KHOẢN ĐÃ ĐĂNG NHẬP TRUY CẬP - CHẶN ANON)
revoke all on public.products from anon;
revoke all on public.customers from anon;
revoke all on public.orders from anon;
revoke all on public.debt_payments from anon;
revoke all on public.store_settings from anon;

grant select, insert, update, delete on public.products to authenticated, service_role;
grant select, insert, update, delete on public.customers to authenticated, service_role;
grant select, insert, update, delete on public.orders to authenticated, service_role;
grant select, insert, update, delete on public.debt_payments to authenticated, service_role;
grant select, insert, update, delete on public.store_settings to authenticated, service_role;

alter table products enable row level security;
alter table customers enable row level security;
alter table orders enable row level security;
alter table debt_payments enable row level security;
alter table store_settings enable row level security;

drop policy if exists "Anon full access products" on products;
drop policy if exists "Authenticated full access products" on products;
create policy "Authenticated full access products" on products for all to authenticated using (true) with check (true);

drop policy if exists "Anon full access customers" on customers;
drop policy if exists "Authenticated full access customers" on customers;
create policy "Authenticated full access customers" on customers for all to authenticated using (true) with check (true);

drop policy if exists "Anon full access orders" on orders;
drop policy if exists "Authenticated full access orders" on orders;
create policy "Authenticated full access orders" on orders for all to authenticated using (true) with check (true);

drop policy if exists "Anon full access debt_payments" on debt_payments;
drop policy if exists "Authenticated full access debt_payments" on debt_payments;
create policy "Authenticated full access debt_payments" on debt_payments for all to authenticated using (true) with check (true);

drop policy if exists "Anon full access store_settings" on store_settings;
drop policy if exists "Authenticated full access store_settings" on store_settings;
create policy "Authenticated full access store_settings" on store_settings for all to authenticated using (true) with check (true);

-- 9. BẬT ĐỒNG BỘ REALTIME TỨC THÌ GIỮA NHIỀU THIẾT BỊ
do $$
begin
  begin alter publication supabase_realtime add table public.products; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.customers; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.orders; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.debt_payments; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.store_settings; exception when duplicate_object then null; end;
end $$;

-- 10. HỆ THỐNG ĐẶT ĐỒ TẾT CÔNG KHAI & QUẢN LÝ ĐƠN TẾT (ADR-0026)
create table if not exists tet_config (
  id text primary key default 'tet_2027',
  data jsonb not null,
  updated_at timestamptz default now()
);

create table if not exists tet_menu_items (
  id text primary key,
  stt integer default 0,
  name text not null,
  category text not null,
  unit text default '',
  preorder_price numeric default 0,
  tet_price numeric default 0,
  description text default '',
  image_url text default '',
  emoji text default '🧧',
  variants jsonb default '[]'::jsonb,
  is_active boolean default true,
  is_sold_out boolean default false,
  updated_at timestamptz default now()
);

create table if not exists tet_preorders (
  id text primary key,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  customer_name text not null,
  customer_phone text not null,
  customer_address text default '',
  delivery_date_lunar text not null,
  delivery_date_solar text default '',
  delivery_time_slot text default '',
  items jsonb not null default '[]'::jsonb,
  price_tier text default 'preorder',
  subtotal numeric default 0,
  deposit_amount numeric default 0,
  deposit_paid boolean default false,
  payment_preference text default 'deposit',
  note text default '',
  status text default 'new',
  linked_pos_order_id text,
  delivery_method text default 'delivery',
  edit_token text,
  linked_customer_id text
);

alter table tet_preorders add column if not exists delivery_method text default 'delivery';
alter table tet_preorders add column if not exists edit_token text;
alter table tet_preorders add column if not exists linked_customer_id text;

revoke all on public.tet_config from anon;
revoke all on public.tet_menu_items from anon;
revoke all on public.tet_preorders from anon;

grant select on public.tet_config to anon;
grant select on public.tet_menu_items to anon;
grant insert on public.tet_preorders to anon;

grant select, insert, update, delete on public.tet_config to authenticated, service_role;
grant select, insert, update, delete on public.tet_menu_items to authenticated, service_role;
grant select, insert, update, delete on public.tet_preorders to authenticated, service_role;

alter table tet_config enable row level security;
alter table tet_menu_items enable row level security;
alter table tet_preorders enable row level security;

drop policy if exists "Anon read tet_config" on tet_config;
create policy "Anon read tet_config" on tet_config for select to anon using (true);
drop policy if exists "Authenticated full access tet_config" on tet_config;
create policy "Authenticated full access tet_config" on tet_config for all to authenticated using (true) with check (true);

drop policy if exists "Anon read active tet_menu_items" on tet_menu_items;
create policy "Anon read active tet_menu_items" on tet_menu_items for select to anon using (is_active = true);
drop policy if exists "Authenticated full access tet_menu_items" on tet_menu_items;
create policy "Authenticated full access tet_menu_items" on tet_menu_items for all to authenticated using (true) with check (true);

drop policy if exists "Anon insert tet_preorders" on tet_preorders;
create policy "Anon insert tet_preorders" on tet_preorders for insert to anon with check (
  status = 'new'
  and deposit_paid = false
  and linked_pos_order_id is null
  and linked_customer_id is null
  and coalesce(delivery_method, 'delivery') in ('delivery', 'pickup_doi_can', 'pickup_long_bien')
  and length(coalesce(edit_token, '')) <= 64
  and subtotal >= 0
  and deposit_amount >= 0
  and jsonb_typeof(items) = 'array'
  and jsonb_array_length(items) between 1 and 50
  and length(id) <= 32
  and length(trim(customer_name)) between 1 and 120
  and length(trim(customer_phone)) between 8 and 30
  and length(coalesce(customer_address, '')) <= 300
  and length(coalesce(note, '')) <= 500
);

create or replace function public.enforce_tet_preorder_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg jsonb := '{}'::jsonb;
  v_has_menu boolean := false;
  v_tier text := 'preorder';
  v_deposit_pct numeric := 50;
  v_clean_phone text := '';
  v_recent_count integer := 0;
  v_item jsonb;
  v_rebuilt_items jsonb := '[]'::jsonb;
  v_menu record;
  v_variant jsonb;
  v_qty numeric;
  v_unit_price numeric;
  v_line_total numeric;
  v_subtotal numeric := 0;
begin
  if coalesce(auth.role(), 'anon') <> 'anon' then
    return NEW;
  end if;

  select data into v_cfg from public.tet_config where id = 'tet_2027' limit 1;
  if coalesce((v_cfg->>'isOpen')::boolean, true) = false then
    raise exception 'Quán hiện đang tạm đóng nhận đơn Tết online.';
  end if;

  v_clean_phone := regexp_replace(coalesce(NEW.customer_phone, ''), '\D', '', 'g');
  if length(v_clean_phone) < 8 then
    raise exception 'Số điện thoại không hợp lệ (cần ít nhất 8 chữ số).';
  end if;

  select count(*) into v_recent_count
  from public.tet_preorders
  where regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g') = v_clean_phone
    and created_at >= now() - interval '10 minutes';

  if v_recent_count >= 5 then
    raise exception 'Bạn vừa gửi quá nhiều đơn liên tiếp, vui lòng thử lại sau vài phút hoặc gọi hotline quán.';
  end if;

  select exists (select 1 from public.tet_menu_items limit 1) into v_has_menu;
  if not v_has_menu then
    return NEW;
  end if;

  v_tier := case when (v_cfg->>'activePriceTier') = 'tet' then 'tet' else 'preorder' end;
  v_deposit_pct := greatest(0, least(100, coalesce((v_cfg->>'depositPercent')::numeric, 50)));

  for v_item in select * from jsonb_array_elements(coalesce(NEW.items, '[]'::jsonb)) loop
    select id, stt, name, preorder_price, tet_price, variants, is_active, is_sold_out
    into v_menu
    from public.tet_menu_items
    where id = v_item->>'itemId'
    limit 1;

    if not found or not v_menu.is_active or v_menu.is_sold_out then
      raise exception 'Món "%" hiện không còn bán hoặc đã hết hàng.', coalesce(v_item->>'name', v_item->>'itemId');
    end if;

    v_qty := coalesce((v_item->>'qty')::numeric, 0);
    if v_qty <= 0 or v_qty > 100 then
      raise exception 'Số lượng mỗi món phải lớn hơn 0 và tối đa 100.';
    end if;

    v_unit_price := case when v_tier = 'tet' then v_menu.tet_price else v_menu.preorder_price end;

    if coalesce(v_item->>'variantId', '') <> '' and jsonb_typeof(v_menu.variants) = 'array' then
      select v into v_variant
      from jsonb_array_elements(v_menu.variants) as v
      where v->>'id' = v_item->>'variantId'
      limit 1;
      if found then
        v_unit_price := case
          when v_tier = 'tet' then coalesce((v_variant->>'tetPrice')::numeric, v_unit_price)
          else coalesce((v_variant->>'preorderPrice')::numeric, v_unit_price)
        end;
      end if;
    end if;

    v_line_total := round(v_unit_price * v_qty);
    v_subtotal := v_subtotal + v_line_total;
    v_rebuilt_items := v_rebuilt_items || jsonb_build_array(
      v_item || jsonb_build_object(
        'stt', v_menu.stt,
        'name', v_menu.name,
        'unitPrice', v_unit_price,
        'lineTotal', v_line_total
      )
    );
  end loop;

  NEW.items := v_rebuilt_items;
  NEW.price_tier := v_tier;
  NEW.subtotal := v_subtotal;
  NEW.deposit_amount := case
    when NEW.payment_preference = 'cod' then 0
    when NEW.payment_preference = 'full' then v_subtotal
    when v_deposit_pct = 0 then 0
    when v_deposit_pct = 100 then v_subtotal
    else round((v_subtotal * v_deposit_pct / 100.0) / 1000.0) * 1000
  end;

  return NEW;
end;
$$;

drop trigger if exists trg_enforce_tet_preorder_integrity on public.tet_preorders;
create trigger trg_enforce_tet_preorder_integrity
  before insert on public.tet_preorders
  for each row execute function public.enforce_tet_preorder_integrity();
drop policy if exists "Authenticated full access tet_preorders" on tet_preorders;
create policy "Authenticated full access tet_preorders" on tet_preorders for all to authenticated using (true) with check (true);

create or replace function public.update_tet_preorder_by_token(
  p_order_id text,
  p_edit_token text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_address text,
  p_delivery_method text,
  p_delivery_date_lunar text,
  p_delivery_date_solar text,
  p_delivery_time_slot text,
  p_items jsonb,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg jsonb := '{}'::jsonb;
  v_order public.tet_preorders%rowtype;
  v_has_menu boolean := false;
  v_tier text := 'preorder';
  v_clean_phone text := '';
  v_item jsonb;
  v_rebuilt_items jsonb := '[]'::jsonb;
  v_menu record;
  v_variant jsonb;
  v_qty numeric;
  v_unit_price numeric;
  v_line_total numeric;
  v_subtotal numeric := 0;
  v_method text := 'delivery';
begin
  if length(trim(coalesce(p_order_id, ''))) = 0 or length(coalesce(p_edit_token, '')) < 16 then
    raise exception 'Mã xác thực chỉnh sửa đơn không hợp lệ.';
  end if;

  select data into v_cfg from public.tet_config where id = 'tet_2027' limit 1;
  if coalesce((v_cfg->>'isOpen')::boolean, true) = false then
    raise exception 'Quán hiện đã tạm khóa chỉnh sửa đơn online. Vui lòng nhắn trực tiếp cho Hằng.';
  end if;

  select * into v_order from public.tet_preorders where id = p_order_id limit 1;
  if not found then
    raise exception 'Không tìm thấy đơn đặt Tết này trên hệ thống.';
  end if;

  if coalesce(v_order.edit_token, '') = '' or v_order.edit_token <> p_edit_token then
    raise exception 'Bạn không có quyền chỉnh sửa đơn này hoặc mã bảo mật không khớp.';
  end if;

  if v_order.linked_pos_order_id is not null or v_order.status not in ('new', 'confirmed') then
    raise exception 'Đơn đã được quán chốt vào hệ thống bán hàng. Vui lòng nhắn trực tiếp cho Hằng nếu cần thay đổi.';
  end if;

  if length(trim(coalesce(p_customer_name, ''))) not between 1 and 120 then
    raise exception 'Tên khách hàng không hợp lệ.';
  end if;

  v_clean_phone := regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g');
  if length(v_clean_phone) < 8 or length(trim(coalesce(p_customer_phone, ''))) > 30 then
    raise exception 'Số điện thoại không hợp lệ (cần ít nhất 8 chữ số).';
  end if;

  v_method := case
    when p_delivery_method in ('delivery', 'pickup_doi_can', 'pickup_long_bien') then p_delivery_method
    else 'delivery'
  end;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Đơn phải có từ 1 đến 50 dòng món.';
  end if;

  v_tier := case when (v_cfg->>'activePriceTier') = 'tet' then 'tet' else coalesce(v_order.price_tier, 'preorder') end;
  select exists (select 1 from public.tet_menu_items limit 1) into v_has_menu;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_qty := coalesce((v_item->>'qty')::numeric, 0);
    if v_qty <= 0 or v_qty > 100 then
      raise exception 'Số lượng mỗi món phải lớn hơn 0 và tối đa 100.';
    end if;

    if v_has_menu then
      select id, stt, name, preorder_price, tet_price, variants, is_active, is_sold_out
      into v_menu
      from public.tet_menu_items
      where id = v_item->>'itemId'
      limit 1;

      if not found or not v_menu.is_active or v_menu.is_sold_out then
        raise exception 'Món "%" hiện không còn bán hoặc đã hết hàng.', coalesce(v_item->>'name', v_item->>'itemId');
      end if;

      v_unit_price := case when v_tier = 'tet' then v_menu.tet_price else v_menu.preorder_price end;
      if coalesce(v_item->>'variantId', '') <> '' and jsonb_typeof(v_menu.variants) = 'array' then
        select v into v_variant
        from jsonb_array_elements(v_menu.variants) as v
        where v->>'id' = v_item->>'variantId'
        limit 1;
        if found then
          v_unit_price := case
            when v_tier = 'tet' then coalesce((v_variant->>'tetPrice')::numeric, v_unit_price)
            else coalesce((v_variant->>'preorderPrice')::numeric, v_unit_price)
          end;
        end if;
      end if;

      v_line_total := round(v_unit_price * v_qty);
      v_subtotal := v_subtotal + v_line_total;
      v_rebuilt_items := v_rebuilt_items || jsonb_build_array(
        v_item || jsonb_build_object(
          'stt', v_menu.stt,
          'name', v_menu.name,
          'unitPrice', v_unit_price,
          'lineTotal', v_line_total
        )
      );
    else
      v_unit_price := greatest(0, coalesce((v_item->>'unitPrice')::numeric, 0));
      v_line_total := round(v_unit_price * v_qty);
      v_subtotal := v_subtotal + v_line_total;
      v_rebuilt_items := v_rebuilt_items || jsonb_build_array(
        v_item || jsonb_build_object(
          'unitPrice', v_unit_price,
          'lineTotal', v_line_total
        )
      );
    end if;
  end loop;

  update public.tet_preorders
  set customer_name = left(trim(p_customer_name), 120),
      customer_phone = left(trim(p_customer_phone), 30),
      customer_address = left(coalesce(p_customer_address, ''), 300),
      delivery_method = v_method,
      delivery_date_lunar = coalesce(p_delivery_date_lunar, ''),
      delivery_date_solar = coalesce(p_delivery_date_solar, ''),
      delivery_time_slot = coalesce(p_delivery_time_slot, ''),
      items = v_rebuilt_items,
      price_tier = v_tier,
      subtotal = v_subtotal,
      note = left(coalesce(p_note, ''), 500),
      updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'id', v_order.id,
    'subtotal', v_subtotal,
    'items', v_rebuilt_items,
    'updatedAt', now()
  );
end;
$$;

grant execute on function public.update_tet_preorder_by_token(
  text, text, text, text, text, text, text, text, text, jsonb, text
) to anon, authenticated;

create or replace function public.cancel_tet_preorder_by_token(
  p_order_id text,
  p_edit_token text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.tet_preorders%rowtype;
  v_note text;
begin
  if length(trim(coalesce(p_order_id, ''))) = 0 or length(coalesce(p_edit_token, '')) < 16 then
    raise exception 'Mã xác thực hủy đơn không hợp lệ.';
  end if;

  select * into v_order from public.tet_preorders where id = p_order_id limit 1;
  if not found then
    raise exception 'Không tìm thấy đơn đặt Tết này trên hệ thống.';
  end if;

  if coalesce(v_order.edit_token, '') = '' or v_order.edit_token <> p_edit_token then
    raise exception 'Bạn không có quyền hủy đơn này hoặc mã bảo mật không khớp.';
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('id', v_order.id, 'status', 'cancelled', 'alreadyCancelled', true);
  end if;

  if v_order.linked_pos_order_id is not null or v_order.status not in ('new', 'confirmed') then
    raise exception 'Đơn đã được quán chốt vào hệ thống bán hàng. Vui lòng nhắn trực tiếp cho Hằng để hủy đơn.';
  end if;

  v_note := trim(coalesce(v_order.note, ''));
  if length(trim(coalesce(p_reason, ''))) > 0 then
    v_note := left(
      case when v_note = '' then '[Khách tự hủy: ' || trim(p_reason) || ']'
           else v_note || ' | [Khách tự hủy: ' || trim(p_reason) || ']' end,
      500
    );
  else
    v_note := left(
      case when v_note = '' then '[Khách tự hủy trên web]'
           else v_note || ' | [Khách tự hủy trên web]' end,
      500
    );
  end if;

  update public.tet_preorders
  set status = 'cancelled',
      note = v_note,
      updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'id', v_order.id,
    'status', 'cancelled',
    'updatedAt', now()
  );
end;
$$;

grant execute on function public.cancel_tet_preorder_by_token(text, text, text) to anon, authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.tet_config; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.tet_menu_items; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.tet_preorders; exception when duplicate_object then null; end;
end $$;

insert into storage.buckets (id, name, public)
values ('tet-menu-images', 'tet-menu-images', true)
on conflict (id) do update set public = true;

drop policy if exists "Public read tet menu images" on storage.objects;
create policy "Public read tet menu images" on storage.objects for select to anon, authenticated using (bucket_id = 'tet-menu-images');
drop policy if exists "Authenticated upload tet menu images" on storage.objects;
create policy "Authenticated upload tet menu images" on storage.objects for all to authenticated using (bucket_id = 'tet-menu-images') with check (bucket_id = 'tet-menu-images');
