import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { TetMenuItem, TetPreorder, TetStoreConfig } from '../types/tet.ts';
import { DEFAULT_TET_CONFIG, INITIAL_TET_MENU_2027 } from '../data/tetMenu2027.ts';
import { generateTetOrderCode } from '../utils/tetOrder.ts';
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
  linked_pos_order_id text
);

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
  and subtotal >= 0
  and deposit_amount >= 0
  and jsonb_typeof(items) = 'array'
  and jsonb_array_length(items) > 0
  and length(trim(customer_name)) > 0
  and length(trim(customer_phone)) >= 8
);
drop policy if exists "Authenticated full access tet_preorders" on tet_preorders;
create policy "Authenticated full access tet_preorders" on tet_preorders for all to authenticated using (true) with check (true);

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

export function transformTetPreorderFromDb(row: any): TetPreorder {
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
    items: Array.isArray(row.items) ? row.items : [],
    priceTier: row.price_tier === 'tet' ? 'tet' : 'preorder',
    subtotal: Number(row.subtotal) || 0,
    depositAmount: Number(row.deposit_amount) || 0,
    depositPaid: Boolean(row.deposit_paid),
    paymentPreference:
      row.payment_preference === 'full' || row.payment_preference === 'cod'
        ? row.payment_preference
        : 'deposit',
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
    items: order.items || [],
    price_tier: order.priceTier || 'preorder',
    subtotal: Number(order.subtotal) || 0,
    deposit_amount: Number(order.depositAmount) || 0,
    deposit_paid: isPublicInsert ? false : Boolean(order.depositPaid),
    payment_preference: order.paymentPreference || 'deposit',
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

    for (let attempt = 0; attempt < 2; attempt++) {
      const row = transformTetPreorderToDb(activeOrder, true);
      const { error } = await client.from('tet_preorders').insert([row]);
      if (!error) {
        return { success: true, savedToCloud: true, orderId: activeOrder.id };
      }
      // Retry once with a fresh code if PK collision (23505) occurs
      if (String(error.code) === '23505' && attempt === 0) {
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

  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.depositPaid !== undefined) dbPatch.deposit_paid = patch.depositPaid;
  if (patch.depositAmount !== undefined) dbPatch.deposit_amount = patch.depositAmount;
  if (patch.linkedPosOrderId !== undefined) dbPatch.linked_pos_order_id = patch.linkedPosOrderId;
  if (patch.note !== undefined) dbPatch.note = patch.note;
  if (patch.deliveryDateLunar !== undefined) dbPatch.delivery_date_lunar = patch.deliveryDateLunar;
  if (patch.deliveryDateSolar !== undefined) dbPatch.delivery_date_solar = patch.deliveryDateSolar;
  if (patch.deliveryTimeSlot !== undefined) dbPatch.delivery_time_slot = patch.deliveryTimeSlot;

  const { error } = await client.from('tet_preorders').update(dbPatch).eq('id', id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function deleteTetPreorderFromCloud(id: string): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Chưa kết nối Supabase' };
  await ensureSupabaseJwtSession();
  const { error } = await client.from('tet_preorders').delete().eq('id', id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

/**
 * Compress an image file client-side to max 800px JPEG, then upload to Supabase Storage `tet-menu-images`.
 * Falls back cleanly to a compact JPEG data URL if the bucket hasn't been created yet.
 */
export async function uploadTetDishImage(
  file: File,
  itemId: string
): Promise<{ url: string; uploadedToStorage: boolean }> {
  const compressedDataUrl = await compressImageToJpegDataUrl(file, 800, 0.8);
  const client = getSupabaseClient();
  if (!client) {
    return { url: compressedDataUrl, uploadedToStorage: false };
  }

  try {
    await ensureSupabaseJwtSession();
    const res = await fetch(compressedDataUrl);
    const blob = await res.blob();
    const filePath = `dishes/${itemId}_${Date.now()}.jpg`;
    const { error } = await client.storage.from('tet-menu-images').upload(filePath, blob, {
      contentType: 'image/jpeg',
      upsert: true,
    });
    if (!error) {
      const { data: pubData } = client.storage.from('tet-menu-images').getPublicUrl(filePath);
      if (pubData?.publicUrl) {
        return { url: pubData.publicUrl, uploadedToStorage: true };
      }
    }
  } catch (e) {
    console.warn('uploadTetDishImage Storage fallback to compressed data URL:', e);
  }

  return { url: compressedDataUrl, uploadedToStorage: false };
}

function compressImageToJpegDataUrl(file: File, maxDim = 800, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Không đọc được file ảnh'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Không thể đọc file ảnh'));
    reader.readAsDataURL(file);
  });
}

export function subscribeToTetPreordersRealtime(onChange: () => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  try {
    const channel = client
      .channel('mxc-tet-preorders-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tet_preorders' },
        () => onChange()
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
