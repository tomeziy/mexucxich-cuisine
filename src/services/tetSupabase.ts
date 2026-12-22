import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { TetDeliveryMethod, TetMenuItem, TetPreorder, TetPreorderItem, TetStoreConfig } from '../types/tet.ts';
import { DEFAULT_TET_CONFIG, INITIAL_TET_MENU_2027 } from '../data/tetMenu2027.ts';
import { generateTetOrderCode, isLegacyNonWebpTetStorageImage } from '../utils/tetOrder.ts';
import {
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_URL,
  ensureSupabaseJwtSession,
  getSupabaseClient,
  getSupabaseConfig,
} from './supabase.ts';

export const TET_CONFIG_ROW_ID = 'tet_2027';

export const TET_SCHEMA_UPGRADE_SQL = `-- CHẠY 1 LẦN TRONG SUPABASE -> SQL EDITOR ĐỂ KÍCH HOẠT TẾT 2027 (ADR-0026)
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
create policy "Authenticated upload tet menu images" on storage.objects for all to authenticated using (bucket_id = 'tet-menu-images') with check (bucket_id = 'tet-menu-images');`;

let publicClient: SupabaseClient | null = null;

/**
 * Isolated stateless Supabase client for public customers at `#/dat-tet`.
 * Never reads/writes staff auth tokens or POS private tables.
 */
export const getPublicTetSupabaseClient = (): SupabaseClient => {
  if (publicClient) return publicClient;
  const cfg = getSupabaseConfig();
  publicClient = createClient(
    cfg.supabaseUrl || DEFAULT_SUPABASE_URL,
    cfg.supabaseAnonKey || DEFAULT_SUPABASE_ANON_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );
  return publicClient;
};

function isMissingRelationError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

export function transformTetMenuItemFromDb(row: any): TetMenuItem {
  return {
    id: row.id,
    stt: Number(row.stt) || 0,
    name: row.name || '',
    category: row.category || '',
    unit: row.unit || '',
    preorderPrice: Number(row.preorder_price) || 0,
    tetPrice: Number(row.tet_price) || 0,
    description: row.description || '',
    imageUrl: row.image_url || '',
    emoji: row.emoji || '🧧',
    variants: Array.isArray(row.variants) && row.variants.length > 0 ? row.variants : undefined,
    isActive: row.is_active !== false,
    isSoldOut: Boolean(row.is_sold_out),
    updatedAt: row.updated_at,
  };
}

export function transformTetMenuItemToDb(item: TetMenuItem) {
  return {
    id: item.id,
    stt: Number(item.stt) || 0,
    name: item.name,
    category: item.category,
    unit: item.unit || '',
    preorder_price: Number(item.preorderPrice) || 0,
    tet_price: Number(item.tetPrice) || 0,
    description: item.description || '',
    image_url: item.imageUrl || '',
    emoji: item.emoji || '🧧',
    variants: item.variants && item.variants.length > 0 ? item.variants : [],
    is_active: item.isActive !== false,
    is_sold_out: Boolean(item.isSoldOut),
    updated_at: item.updatedAt || new Date().toISOString(),
  };
}

function isMissingColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('delivery_method') ||
    msg.includes('edit_token') ||
    msg.includes('linked_customer_id')
  );
}

function isMissingFunctionError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function')
  );
}

export function transformTetPreorderFromDb(row: any): TetPreorder {
  const deliveryMethod: TetDeliveryMethod =
    row.delivery_method === 'pickup_doi_can' || row.delivery_method === 'pickup_long_bien'
      ? row.delivery_method
      : 'delivery';

  return {
    id: row.id,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at,
    customerName: row.customer_name || '',
    customerPhone: row.customer_phone || '',
    customerAddress: row.customer_address || '',
    deliveryDateLunar: row.delivery_date_lunar || '',
    deliveryDateSolar: row.delivery_date_solar || '',
    deliveryTimeSlot: row.delivery_time_slot || '',
    deliveryMethod,
    editToken: row.edit_token || undefined,
    linkedCustomerId: row.linked_customer_id || undefined,
    items: Array.isArray(row.items) ? row.items : [],
    priceTier: row.price_tier === 'tet' ? 'tet' : 'preorder',
    subtotal: Number(row.subtotal) || 0,
    depositAmount: Number(row.deposit_amount) || 0,
    depositPaid: Boolean(row.deposit_paid),
    paymentPreference:
      row.payment_preference === 'full' || row.payment_preference === 'deposit'
        ? row.payment_preference
        : 'cod',
    note: row.note || '',
    status: row.status || 'new',
    linkedPosOrderId: row.linked_pos_order_id || undefined,
  };
}

export function transformTetPreorderToDb(order: TetPreorder, isPublicInsert = false) {
  return {
    id: order.id,
    created_at: order.createdAt || new Date().toISOString(),
    updated_at: order.updatedAt || new Date().toISOString(),
    customer_name: order.customerName,
    customer_phone: order.customerPhone,
    customer_address: order.customerAddress || '',
    delivery_date_lunar: order.deliveryDateLunar,
    delivery_date_solar: order.deliveryDateSolar || '',
    delivery_time_slot: order.deliveryTimeSlot || '',
    delivery_method: order.deliveryMethod || 'delivery',
    edit_token: order.editToken || null,
    linked_customer_id: isPublicInsert ? null : order.linkedCustomerId || null,
    items: order.items || [],
    price_tier: order.priceTier || 'preorder',
    subtotal: Number(order.subtotal) || 0,
    deposit_amount: isPublicInsert ? 0 : Number(order.depositAmount) || 0,
    deposit_paid: isPublicInsert ? false : Boolean(order.depositPaid),
    payment_preference: order.paymentPreference || 'cod',
    note: order.note || '',
    status: isPublicInsert ? 'new' : order.status || 'new',
    linked_pos_order_id: isPublicInsert ? null : order.linkedPosOrderId || null,
  };
}

/**
 * Public customer storefront loader. Gracefully falls back to built-in 79-item seed if
 * Supabase tables are empty or SQL hasn't been executed yet.
 */
export async function fetchPublicTetStorefront(): Promise<{
  config: TetStoreConfig;
  items: TetMenuItem[];
  source: 'cloud' | 'seed';
}> {
  try {
    const client = getPublicTetSupabaseClient();
    const [cfgRes, menuRes] = await Promise.all([
      client.from('tet_config').select('*').eq('id', TET_CONFIG_ROW_ID).maybeSingle(),
      client
        .from('tet_menu_items')
        .select('*')
        .eq('is_active', true)
        .order('stt', { ascending: true }),
    ]);

    const config: TetStoreConfig =
      !cfgRes.error && cfgRes.data?.data
        ? { ...DEFAULT_TET_CONFIG, ...cfgRes.data.data }
        : DEFAULT_TET_CONFIG;

    if (!menuRes.error && Array.isArray(menuRes.data) && menuRes.data.length > 0) {
      return {
        config,
        items: menuRes.data.map(transformTetMenuItemFromDb),
        source: 'cloud',
      };
    }

    return { config, items: INITIAL_TET_MENU_2027, source: 'seed' };
  } catch (e) {
    console.warn('fetchPublicTetStorefront fallback to built-in 79-item seed:', e);
    return { config: DEFAULT_TET_CONFIG, items: INITIAL_TET_MENU_2027, source: 'seed' };
  }
}

export async function submitPublicTetPreorder(order: TetPreorder): Promise<{
  success: boolean;
  savedToCloud: boolean;
  orderId: string;
  error?: string;
}> {
  try {
    const client = getPublicTetSupabaseClient();
    let activeOrder = order;
    let omitNewColumns = false;

    for (let attempt = 0; attempt < 3; attempt++) {
      const fullRow = transformTetPreorderToDb(activeOrder, true);
      const row = omitNewColumns
        ? (() => {
            const { delivery_method: _dm, edit_token: _et, linked_customer_id: _lc, ...legacy } = fullRow;
            return legacy;
          })()
        : fullRow;

      const { error } = await client.from('tet_preorders').insert([row]);
      if (!error) {
        return { success: true, savedToCloud: true, orderId: activeOrder.id };
      }
      // Graceful fallback if SQL migration columns are not added yet on live Supabase
      if (isMissingColumnError(error) && !omitNewColumns) {
        omitNewColumns = true;
        continue;
      }
      // Retry once with a fresh code if PK collision (23505) occurs
      if (String(error.code) === '23505' && attempt < 2) {
        activeOrder = { ...activeOrder, id: generateTetOrderCode() };
        continue;
      }
      console.warn('submitPublicTetPreorder error:', error);
      return {
        success: false,
        savedToCloud: false,
        orderId: activeOrder.id,
        error: isMissingRelationError(error) ? 'TABLES_MISSING' : error.message,
      };
    }

    return {
      success: false,
      savedToCloud: false,
      orderId: activeOrder.id,
      error: 'Không thể gửi đơn lên Cloud',
    };
  } catch (e: any) {
    return {
      success: false,
      savedToCloud: false,
      orderId: order.id,
      error: e?.message || 'Network error',
    };
  }
}

export async function updatePublicTetPreorderByToken(
  order: TetPreorder,
  editToken: string
): Promise<{
  success: boolean;
  updatedSubtotal?: number;
  updatedItems?: TetPreorderItem[];
  locked?: boolean;
  rpcMissing?: boolean;
  error?: string;
}> {
  try {
    const client = getPublicTetSupabaseClient();
    const { data, error } = await client.rpc('update_tet_preorder_by_token', {
      p_order_id: order.id,
      p_edit_token: editToken,
      p_customer_name: order.customerName,
      p_customer_phone: order.customerPhone,
      p_customer_address: order.customerAddress || '',
      p_delivery_method: order.deliveryMethod || 'delivery',
      p_delivery_date_lunar: order.deliveryDateLunar,
      p_delivery_date_solar: order.deliveryDateSolar || '',
      p_delivery_time_slot: order.deliveryTimeSlot || '',
      p_items: order.items || [],
      p_note: order.note || '',
    });

    if (error) {
      const msg = String(error.message || '');
      return {
        success: false,
        locked: msg.toLowerCase().includes('chốt') || msg.toLowerCase().includes('khóa'),
        rpcMissing: isMissingFunctionError(error),
        error: msg || 'Không cập nhật được đơn trên Cloud',
      };
    }

    return {
      success: true,
      updatedSubtotal: typeof data?.subtotal === 'number' ? data.subtotal : order.subtotal,
      updatedItems: Array.isArray(data?.items) ? data.items : order.items,
    };
  } catch (e: any) {
    return {
      success: false,
      error: e?.message || 'Network error',
    };
  }
}

export async function cancelPublicTetPreorderByToken(
  orderId: string,
  editToken: string,
  reason = ''
): Promise<{
  success: boolean;
  locked?: boolean;
  rpcMissing?: boolean;
  error?: string;
}> {
  try {
    const client = getPublicTetSupabaseClient();
    const { error } = await client.rpc('cancel_tet_preorder_by_token', {
      p_order_id: orderId,
      p_edit_token: editToken,
      p_reason: reason,
    });

    if (error) {
      const msg = String(error.message || '');
      return {
        success: false,
        locked: msg.toLowerCase().includes('chốt') || msg.toLowerCase().includes('khóa'),
        rpcMissing: isMissingFunctionError(error),
        error: msg || 'Không hủy được đơn trên Cloud',
      };
    }

    return { success: true };
  } catch (e: any) {
    return {
      success: false,
      error: e?.message || 'Network error',
    };
  }
}

export async function fetchAdminTetPreordersOnly(): Promise<{
  preorders: TetPreorder[];
  error?: string;
}> {
  try {
    const client = getSupabaseClient();
    if (!client) return { preorders: [], error: 'Chưa kết nối Supabase' };
    await ensureSupabaseJwtSession();
    const { data, error } = await client
      .from('tet_preorders')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) return { preorders: [], error: error.message };
    return {
      preorders: Array.isArray(data) ? data.map(transformTetPreorderFromDb) : [],
    };
  } catch (e: any) {
    return { preorders: [], error: e?.message || 'Network error' };
  }
}

export async function fetchAdminTetData(): Promise<{
  config: TetStoreConfig;
  items: TetMenuItem[];
  preorders: TetPreorder[];
  tablesMissing: boolean;
  cloudItemCount: number;
  error?: string;
}> {
  try {
    const client = getSupabaseClient();
    if (!client) {
      return {
        config: DEFAULT_TET_CONFIG,
        items: INITIAL_TET_MENU_2027,
        preorders: [],
        tablesMissing: true,
        cloudItemCount: 0,
      };
    }

    await ensureSupabaseJwtSession();

    const [cfgRes, menuRes, ordRes] = await Promise.all([
      client.from('tet_config').select('*').eq('id', TET_CONFIG_ROW_ID).maybeSingle(),
      client.from('tet_menu_items').select('*').order('stt', { ascending: true }),
      client.from('tet_preorders').select('*').order('created_at', { ascending: false }),
    ]);

    const tablesMissing =
      isMissingRelationError(cfgRes.error) ||
      isMissingRelationError(menuRes.error) ||
      isMissingRelationError(ordRes.error);

    const config: TetStoreConfig =
      !cfgRes.error && cfgRes.data?.data
        ? { ...DEFAULT_TET_CONFIG, ...cfgRes.data.data }
        : DEFAULT_TET_CONFIG;

    const cloudItems =
      !menuRes.error && Array.isArray(menuRes.data)
        ? menuRes.data.map(transformTetMenuItemFromDb)
        : [];

    const preorders =
      !ordRes.error && Array.isArray(ordRes.data)
        ? ordRes.data.map(transformTetPreorderFromDb)
        : [];

    return {
      config,
      items: cloudItems.length > 0 ? cloudItems : INITIAL_TET_MENU_2027,
      preorders,
      tablesMissing,
      cloudItemCount: cloudItems.length,
    };
  } catch (e: any) {
    console.warn('fetchAdminTetData error:', e);
    return {
      config: DEFAULT_TET_CONFIG,
      items: INITIAL_TET_MENU_2027,
      preorders: [],
      tablesMissing: false,
      cloudItemCount: 0,
      error: e?.message || 'Không tải được dữ liệu Tết từ Cloud',
    };
  }
}

export async function saveTetConfigToCloud(config: TetStoreConfig): Promise<{ success: boolean; error?: string }> {
  try {
    const client = getSupabaseClient();
    if (!client) return { success: false, error: 'Chưa kết nối Supabase' };
    await ensureSupabaseJwtSession();
    const payload = { ...config, updatedAt: new Date().toISOString() };
    const { error } = await client.from('tet_config').upsert(
      {
        id: TET_CONFIG_ROW_ID,
        data: payload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e?.message || 'Network error' };
  }
}

export async function seedTetMenuToCloud(
  items: TetMenuItem[],
  config: TetStoreConfig
): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    const client = getSupabaseClient();
    if (!client) return { success: false, count: 0, error: 'Chưa kết nối Supabase' };
    await ensureSupabaseJwtSession();

    const rows = items.map(transformTetMenuItemToDb);
    const { error: menuErr } = await client.from('tet_menu_items').upsert(rows, { onConflict: 'id' });
    if (menuErr) {
      return { success: false, count: 0, error: menuErr.message };
    }

    const cfgRes = await saveTetConfigToCloud(config);
    if (!cfgRes.success) {
      return { success: false, count: rows.length, error: cfgRes.error };
    }
    return { success: true, count: rows.length };
  } catch (e: any) {
    return { success: false, count: 0, error: e?.message || 'Network error' };
  }
}

export async function upsertTetMenuItemToCloud(item: TetMenuItem): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Chưa kết nối Supabase' };
  await ensureSupabaseJwtSession();
  const { error } = await client
    .from('tet_menu_items')
    .upsert(transformTetMenuItemToDb(item), { onConflict: 'id' });
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function deleteTetMenuItemFromCloud(id: string): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Chưa kết nối Supabase' };
  await ensureSupabaseJwtSession();
  const { error } = await client.from('tet_menu_items').delete().eq('id', id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function updateTetPreorderInCloud(
  id: string,
  patch: Partial<TetPreorder>
): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Chưa kết nối Supabase' };
  await ensureSupabaseJwtSession();
  markLocalTetPreorderMutation(id);

  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.depositPaid !== undefined) dbPatch.deposit_paid = patch.depositPaid;
  if (patch.depositAmount !== undefined) dbPatch.deposit_amount = patch.depositAmount;
  if (patch.linkedPosOrderId !== undefined) dbPatch.linked_pos_order_id = patch.linkedPosOrderId;
  if (patch.linkedCustomerId !== undefined) dbPatch.linked_customer_id = patch.linkedCustomerId;
  if (patch.customerName !== undefined) dbPatch.customer_name = patch.customerName;
  if (patch.customerPhone !== undefined) dbPatch.customer_phone = patch.customerPhone;
  if (patch.customerAddress !== undefined) dbPatch.customer_address = patch.customerAddress;
  if (patch.deliveryMethod !== undefined) dbPatch.delivery_method = patch.deliveryMethod;
  if (patch.deliveryDateLunar !== undefined) dbPatch.delivery_date_lunar = patch.deliveryDateLunar;
  if (patch.deliveryDateSolar !== undefined) dbPatch.delivery_date_solar = patch.deliveryDateSolar;
  if (patch.deliveryTimeSlot !== undefined) dbPatch.delivery_time_slot = patch.deliveryTimeSlot;
  if (patch.items !== undefined) dbPatch.items = patch.items;
  if (patch.subtotal !== undefined) dbPatch.subtotal = patch.subtotal;
  if (patch.note !== undefined) dbPatch.note = patch.note;

  const { error } = await client.from('tet_preorders').update(dbPatch).eq('id', id);
  if (error && isMissingColumnError(error)) {
    const { delivery_method: _dm, linked_customer_id: _lc, ...legacyPatch } = dbPatch;
    const retry = await client.from('tet_preorders').update(legacyPatch).eq('id', id);
    if (retry.error) return { success: false, error: retry.error.message };
    return { success: true };
  }
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function deleteTetPreorderFromCloud(id: string): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Chưa kết nối Supabase' };
  await ensureSupabaseJwtSession();
  markLocalTetPreorderMutation(id);
  const { error } = await client.from('tet_preorders').delete().eq('id', id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

/**
 * Compress an image file/blob client-side to WebP (800px full + optional 240px list thumbnail),
 * falling back to JPEG only on older browsers without Canvas WebP encoding.
 * Uploads strictly to Supabase Storage `tet-menu-images` with 1-year immutable caching.
 */
export async function uploadTetDishImage(
  file: File | Blob,
  itemId: string,
  options?: { generateThumb?: boolean }
): Promise<{
  success: boolean;
  url?: string;
  thumbUrl?: string;
  fullBytes?: number;
  thumbBytes?: number;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, error: 'Chưa kết nối được Supabase.' };
  }

  try {
    const generateThumb = options?.generateThumb !== false;
    const ts = Date.now();
    const img = await loadImageFromBlob(file);

    const fullEncoded = encodeResizedImage(img, 800, 0.78);
    const fullExt = fullEncoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const fullPath = `dishes/${itemId}_${ts}.${fullExt}`;
    const fullBlob = dataUrlToBlob(fullEncoded.dataUrl, fullEncoded.mimeType);

    let thumbPath = '';
    let thumbBlob: Blob | null = null;
    if (generateThumb && fullEncoded.mimeType === 'image/webp') {
      const thumbEncoded = encodeResizedImage(img, 240, 0.72);
      if (thumbEncoded.mimeType === 'image/webp') {
        thumbPath = `dishes/${itemId}_${ts}_thumb.webp`;
        thumbBlob = dataUrlToBlob(thumbEncoded.dataUrl, 'image/webp');
      }
    }

    await ensureSupabaseJwtSession();

    const uploadTasks: Array<Promise<{ error: any }>> = [
      client.storage.from('tet-menu-images').upload(fullPath, fullBlob, {
        contentType: fullEncoded.mimeType,
        cacheControl: '31536000',
        upsert: true,
      }),
    ];
    if (thumbPath && thumbBlob) {
      uploadTasks.push(
        client.storage.from('tet-menu-images').upload(thumbPath, thumbBlob, {
          contentType: 'image/webp',
          cacheControl: '31536000',
          upsert: true,
        })
      );
    }

    const results = await Promise.all(uploadTasks);
    const fullUploadError = results[0]?.error;
    if (fullUploadError) {
      return {
        success: false,
        error: `Upload Storage thất bại (${fullUploadError.message}). Hãy chắc chắn bạn đã chạy SQL tạo bucket "tet-menu-images" và đang đăng nhập đúng phiên.`,
      };
    }

    const { data: pubData } = client.storage.from('tet-menu-images').getPublicUrl(fullPath);
    if (!pubData?.publicUrl) {
      return { success: false, error: 'Không lấy được URL công khai từ Supabase Storage.' };
    }

    let thumbUrl: string | undefined;
    if (thumbPath && results[1] && !results[1].error) {
      thumbUrl = client.storage.from('tet-menu-images').getPublicUrl(thumbPath).data?.publicUrl;
    }

    return {
      success: true,
      url: pubData.publicUrl,
      thumbUrl,
      fullBytes: fullBlob.size,
      thumbBytes: thumbBlob?.size,
    };
  } catch (e: any) {
    return {
      success: false,
      error: e?.message || 'Lỗi tải ảnh lên Supabase Storage.',
    };
  }
}

export async function reoptimizeLegacyTetDishImages(
  items: TetMenuItem[],
  onProgress?: (info: {
    current: number;
    total: number;
    dishName: string;
    savedKB: number;
  }) => void
): Promise<{
  updatedItems: TetMenuItem[];
  processed: number;
  failed: number;
  savedKB: number;
}> {
  const targets = items.filter(m => isLegacyNonWebpTetStorageImage(m.imageUrl));
  if (targets.length === 0) {
    return { updatedItems: items, processed: 0, failed: 0, savedKB: 0 };
  }

  const client = getSupabaseClient();
  const updatedById = new Map<string, TetMenuItem>();
  let processed = 0;
  let failed = 0;
  let totalSavedBytes = 0;

  for (let i = 0; i < targets.length; i++) {
    const dish = targets[i];
    try {
      const resp = await fetch(dish.imageUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const oldBlob = await resp.blob();
      const upRes = await uploadTetDishImage(oldBlob, dish.id, { generateThumb: true });
      if (!upRes.success || !upRes.url) {
        throw new Error(upRes.error || 'Upload failed');
      }

      const nextDish: TetMenuItem = {
        ...dish,
        imageUrl: upRes.url,
        updatedAt: new Date().toISOString(),
      };
      const saveRes = await upsertTetMenuItemToCloud(nextDish);
      if (!saveRes.success) {
        throw new Error(saveRes.error || 'DB update failed');
      }

      updatedById.set(dish.id, nextDish);
      processed += 1;
      const deltaBytes = oldBlob.size - (upRes.fullBytes || 0);
      totalSavedBytes += deltaBytes;

      // Best-effort cleanup of replaced legacy JPEG path
      const pathMatch = dish.imageUrl.match(
        /\/storage\/v1\/object\/public\/tet-menu-images\/(.+?)(?:\?.*)?$/
      );
      if (client && pathMatch?.[1]) {
        client.storage
          .from('tet-menu-images')
          .remove([decodeURIComponent(pathMatch[1])])
          .catch(() => {
            // non-critical cleanup
          });
      }
    } catch (e) {
      console.warn('reoptimizeLegacyTetDishImages failed for', dish.id, e);
      failed += 1;
    }

    if (onProgress) {
      onProgress({
        current: i + 1,
        total: targets.length,
        dishName: dish.name,
        savedKB: Math.round(totalSavedBytes / 1024),
      });
    }
  }

  return {
    updatedItems: items.map(m => updatedById.get(m.id) || m),
    processed,
    failed,
    savedKB: Math.round(totalSavedBytes / 1024),
  };
}

function loadImageFromBlob(file: File | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Không đọc được file ảnh'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Không thể đọc file ảnh'));
    reader.readAsDataURL(file);
  });
}

function encodeResizedImage(
  img: HTMLImageElement,
  maxDim = 800,
  quality = 0.78
): { dataUrl: string; mimeType: 'image/webp' | 'image/jpeg' } {
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.max(1, Math.round((height * maxDim) / width));
      width = maxDim;
    } else {
      width = Math.max(1, Math.round((width * maxDim) / height));
      height = maxDim;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không khởi tạo được bộ nén ảnh trình duyệt.');
  }
  ctx.drawImage(img, 0, 0, width, height);

  const webpDataUrl = canvas.toDataURL('image/webp', quality);
  if (webpDataUrl.startsWith('data:image/webp')) {
    return { dataUrl: webpDataUrl, mimeType: 'image/webp' };
  }
  return { dataUrl: canvas.toDataURL('image/jpeg', Math.min(0.85, quality + 0.02)), mimeType: 'image/jpeg' };
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
  const binary = atob(parts[1] || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

const recentLocalMutations = new Map<string, number>();

export function markLocalTetPreorderMutation(orderId: string): void {
  if (!orderId) return;
  const now = Date.now();
  recentLocalMutations.set(orderId, now);
  // Prune entries older than 10 seconds
  for (const [k, ts] of recentLocalMutations.entries()) {
    if (now - ts > 10000) recentLocalMutations.delete(k);
  }
}

export function isLocalTetPreorderMutation(orderId: string, ttlMs = 6000): boolean {
  const ts = recentLocalMutations.get(orderId);
  if (!ts) return false;
  if (Date.now() - ts > ttlMs) {
    recentLocalMutations.delete(orderId);
    return false;
  }
  return true;
}

export interface TetPreorderRealtimePayload {
  eventType: string;
  newRow?: Record<string, any> | null;
  oldRow?: Record<string, any> | null;
}

export function subscribeToTetPreordersRealtime(
  onChange: (payload?: TetPreorderRealtimePayload) => void,
  channelSuffix = 'default'
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  try {
    const channel = client
      .channel(`mxc-tet-preorders-realtime-${channelSuffix}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tet_preorders' },
        (payload: any) =>
          onChange({
            eventType: String(payload?.eventType || ''),
            newRow: payload?.new || null,
            oldRow: payload?.old || null,
          })
      )
      .subscribe();
    return () => {
      try {
        client.removeChannel(channel);
      } catch {
        // ignore cleanup
      }
    };
  } catch {
    return () => {};
  }
}
