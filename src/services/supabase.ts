import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Product, Customer, Order, DebtPayment, ReceiptSettings, CloudConfig } from '../types/index.ts';
import { DEMO_PRODUCT_IDS, DEMO_CUSTOMER_IDS } from '../data/initialData.ts';
import { removeVietnameseTones } from '../utils/vietnamese.ts';
import { normalizeAddressList } from '../utils/addressUtils.ts';
import {
  calculateStockDelta,
  getEntityTimestamp,
  resolveProductConflict,
  resolveCustomerConflict,
  mergeProductsWithConflictResolution,
  mergeCustomersWithConflictResolution,
  mergeOrders,
  mergeDebtPayments,
  applyCatalogAntiShrinkGuard,
} from './syncConflict.ts';

import type { StoreAuthConfig, StoreRole } from '../utils/auth.ts';
import {
  STORE_AUTH_CONFIG_ROW_ID,
  ADMIN_AUTH_CONFIG_ROW_ID,
  stripAuthEmailDomain,
  normalizeUsernameToEmail,
  inferRoleFromUsernameOrMetadata,
} from '../utils/auth.ts';

export {
  calculateStockDelta,
  getEntityTimestamp,
  resolveProductConflict,
  resolveCustomerConflict,
  mergeProductsWithConflictResolution,
  mergeCustomersWithConflictResolution,
  mergeOrders,
  mergeDebtPayments,
  applyCatalogAntiShrinkGuard,
  STORE_AUTH_CONFIG_ROW_ID,
  ADMIN_AUTH_CONFIG_ROW_ID,
};

const CLOUD_CONFIG_KEY = 'mexucxich_cloud_config';
export const CLOUD_TOMBSTONES_ROW_ID = 'cloud_tombstones_v1';

export const DEFAULT_SUPABASE_URL = 'https://lfbrlicpptedjypryswo.supabase.co';
export const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_XmpBtPNysCkaLPnPR1gSkQ_eCfnjNbt';

export const getSupabaseConfig = (): CloudConfig => {
  const envUrl = (import.meta as any).env?.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const envKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;

  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(CLOUD_CONFIG_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const rawUrl = typeof parsed?.supabaseUrl === 'string' ? parsed.supabaseUrl.trim() : '';
        const rawKey = typeof parsed?.supabaseAnonKey === 'string' ? parsed.supabaseAnonKey.trim() : '';
        const isValidUrl = rawUrl.startsWith('http://') || rawUrl.startsWith('https://');
        const healed: CloudConfig = {
          supabaseUrl: isValidUrl ? rawUrl : envUrl,
          supabaseAnonKey: rawKey || envKey,
          // Always enforce autoSync: true so any opened browser pulls latest Cloud data
          autoSync: true,
          lastSyncedAt: parsed?.lastSyncedAt,
        };
        if (!isValidUrl || !rawKey || parsed?.autoSync !== true) {
          try {
            localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(healed));
          } catch {
            // ignore storage errors
          }
        }
        return healed;
      }
    }
  } catch (e) {
    console.error('Error reading cloud config:', e);
  }

  return {
    supabaseUrl: envUrl,
    supabaseAnonKey: envKey,
    autoSync: !!(envUrl && envKey),
    lastSyncedAt: undefined,
  };
};

let cachedClient: SupabaseClient | null = null;
let cachedClientKey = '';

export const saveSupabaseConfig = (config: CloudConfig): void => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(config));
    }
  } catch (e) {
    console.warn('saveSupabaseConfig storage warning:', e);
  }
  const nextKey = `${config.supabaseUrl}::${config.supabaseAnonKey}`;
  // Only reset singleton when URL or Anon Key actually changes; updating lastSyncedAt must preserve active JWT/Realtime
  if (cachedClientKey && cachedClientKey !== nextKey) {
    cachedClient = null;
    cachedClientKey = '';
  }
};

export const getSupabaseClient = (): SupabaseClient | null => {
  if (cachedClient) return cachedClient;

  const config = getSupabaseConfig();
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    return null;
  }

  try {
    const hasWindowStorage = typeof window !== 'undefined' && typeof localStorage !== 'undefined';
    cachedClient = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        persistSession: hasWindowStorage,
        autoRefreshToken: hasWindowStorage,
        detectSessionInUrl: hasWindowStorage,
      },
    });
    cachedClientKey = `${config.supabaseUrl}::${config.supabaseAnonKey}`;
    return cachedClient;
  } catch (e) {
    console.error('Failed to create Supabase client:', e);
    return null;
  }
};

/**
 * Kiểm tra kết nối tới Supabase với URL và Key cụ thể
 */
export const testSupabaseConnection = async (
  url: string,
  key: string
): Promise<{ success: boolean; message: string }> => {
  if (!url || !key) {
    return { success: false, message: 'Vui lòng nhập đầy đủ Supabase URL và Anon Public Key!' };
  }

  try {
    const client = createClient(url, key, { auth: { persistSession: false } });
    const { error } = await client.from('products').select('id').limit(1);

    if (error) {
      if (error.message.includes('relation "public.products" does not exist') || error.code === '42P01') {
        return {
          success: false,
          message: 'Kết nối được nhưng chưa chạy file SQL tạo bảng! Vui lòng vào SQL Editor trên Supabase chạy file supabase_schema.sql.',
        };
      }
      return { success: false, message: `Lỗi kết nối: ${error.message}` };
    }

    return { success: true, message: 'Kết nối Supabase thành công 100%! Cơ sở dữ liệu đã sẵn sàng.' };
  } catch (e: any) {
    return { success: false, message: `Không thể kết nối tới máy chủ: ${e.message || e}` };
  }
};

// Data Transformers
export const transformProductToDb = (p: Product) => ({
  id: p.id,
  name: p.name,
  category: p.category,
  unit: p.unit,
  price: p.price,
  cost: p.cost,
  stock: p.stock,
  image: p.image,
  created_at: p.createdAt || new Date().toISOString(),
  updated_at: p.updatedAt || p.createdAt || new Date().toISOString(),
});

export const transformProductFromDb = (row: any): Product => ({
  id: row.id,
  name: row.name,
  category: row.category,
  unit: row.unit,
  price: Number(row.price) || 0,
  cost: Number(row.cost) || 0,
  stock: Number(row.stock) || 0,
  image: row.image || '🌭',
  createdAt: row.created_at,
  updatedAt: row.updated_at || row.created_at,
});

export const transformCustomerToDb = (c: Customer) => {
  const normAddr = normalizeAddressList(c.address || '', c.extraAddresses);
  return {
    id: c.id,
    name: c.name,
    phone: c.phone2 ? `${c.phone || ''} / ${c.phone2}` : (c.phone || ''),
    address: normAddr.address,
    extra_addresses: normAddr.extraAddresses || [],
    debt: c.debt || 0,
    total_spent: c.totalSpent || 0,
    order_count: c.orderCount || 0,
    created_at: c.createdAt || new Date().toISOString(),
    updated_at: c.updatedAt || c.createdAt || new Date().toISOString(),
  };
};

export const transformCustomerFromDb = (row: any): Customer => {
  let phone = row.phone || '';
  let phone2: string | undefined = row.phone2 ? String(row.phone2).trim() : undefined;

  if (!phone2 && phone.includes(' / ')) {
    const parts = phone.split(' / ');
    phone = parts[0].trim();
    phone2 = parts.slice(1).join(' / ').trim() || undefined;
  }

  const rawExtras = Array.isArray(row.extra_addresses)
    ? row.extra_addresses.map((a: any) => String(a || '').trim()).filter(Boolean)
    : undefined;
  const normAddr = normalizeAddressList(row.address || '', rawExtras);

  return {
    id: row.id,
    name: row.name,
    phone,
    phone2,
    address: normAddr.address,
    extraAddresses: normAddr.extraAddresses,
    debt: Number(row.debt) || 0,
    totalSpent: Number(row.total_spent) || 0,
    orderCount: Number(row.order_count) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
};

export const transformOrderToDb = (o: Order) => ({
  id: o.id,
  created_at: o.createdAt || new Date().toISOString(),
  updated_at: o.updatedAt || o.createdAt || new Date().toISOString(),
  customer_id: o.customerId,
  customer_name: o.customerName,
  customer_phone: o.customerPhone || '',
  customer_address: o.customerAddress || '',
  order_type: o.orderType,
  status: o.status,
  items: o.items || [],
  subtotal: o.subtotal || 0,
  discount_type: o.discountType,
  discount_value: o.discountValue || 0,
  discount_amount: o.discountAmount || 0,
  shipping_fee: o.shippingFee || 0,
  shipping_note: o.shippingNote || '',
  total: o.total || 0,
  payment_method: o.paymentMethod,
  cash_given: o.cashGiven || 0,
  change: o.change || 0,
  paid_amount: o.paidAmount || 0,
  debt_amount: o.debtAmount || 0,
});

export const transformOrderFromDb = (row: any): Order => ({
  id: row.id,
  createdAt: row.created_at,
  updatedAt: row.updated_at || row.created_at,
  customerId: row.customer_id,
  customerName: row.customer_name,
  customerPhone: row.customer_phone,
  customerAddress: row.customer_address,
  orderType: row.order_type,
  status: row.status,
  items: row.items || [],
  subtotal: Number(row.subtotal) || 0,
  discountType: row.discount_type || 'cash',
  discountValue: Number(row.discount_value) || 0,
  discountAmount: Number(row.discount_amount) || 0,
  shippingFee: Number(row.shipping_fee) || 0,
  shippingNote: row.shipping_note || '',
  total: Number(row.total) || 0,
  paymentMethod: row.payment_method || 'cash',
  cashGiven: Number(row.cash_given) || 0,
  change: Number(row.change) || 0,
  paidAmount: Number(row.paid_amount) || 0,
  debtAmount: Number(row.debt_amount) || 0,
});

export const transformDebtPaymentToDb = (dp: DebtPayment) => ({
  id: dp.id,
  customer_id: dp.customerId,
  customer_name: dp.customerName,
  amount: dp.amount,
  payment_method: dp.paymentMethod,
  note: dp.note || '',
  created_at: dp.createdAt || new Date().toISOString(),
  updated_at: dp.updatedAt || dp.createdAt || new Date().toISOString(),
});

export const transformDebtPaymentFromDb = (row: any): DebtPayment => ({
  id: row.id,
  customerId: row.customer_id,
  customerName: row.customer_name,
  amount: Number(row.amount) || 0,
  paymentMethod: row.payment_method || 'cash',
  note: row.note || '',
  createdAt: row.created_at,
  updatedAt: row.updated_at || row.created_at,
});

let cloudExtraAddressesUnsupported = false;
const schemaSupportListeners = new Set<(unsupported: boolean) => void>();

export function isCloudExtraAddressesUnsupported(): boolean {
  return cloudExtraAddressesUnsupported;
}

export function setCloudExtraAddressesUnsupported(unsupported: boolean): void {
  if (cloudExtraAddressesUnsupported !== unsupported) {
    cloudExtraAddressesUnsupported = unsupported;
    for (const listener of schemaSupportListeners) {
      listener(unsupported);
    }
  }
}

export function subscribeCloudExtraAddressesSupport(listener: (unsupported: boolean) => void): () => void {
  schemaSupportListeners.add(listener);
  return () => schemaSupportListeners.delete(listener);
}

/**
 * Strip a specific column from single object or array of objects.
 */
export function stripColumn<T>(data: T, column: string): T {
  if (data === null || data === undefined) return data;
  if (Array.isArray(data)) {
    return data.map(item => stripColumn(item, column)) as unknown as T;
  }
  if (typeof data === 'object') {
    const copy: any = { ...data };
    delete copy[column];
    return copy as T;
  }
  return data;
}

/**
 * Strip 'updated_at' field recursively or from single/array objects.
 * Used as defensive fallback when production Supabase lacks 'updated_at' column (PGRST204).
 */
export function stripUpdatedAt<T>(data: T): T {
  return stripColumn(data, 'updated_at');
}

/**
 * Extract missing column name from PostgREST PGRST204 or Postgres 42703 error messages.
 */
export function extractMissingColumnName(error: any): string | null {
  if (!error) return null;
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  const pgrstMatch = msg.match(/Could not find the ['"]([a-zA-Z0-9_]+)['"] column/i);
  if (pgrstMatch) return pgrstMatch[1];
  const pgMatch = msg.match(/column ['"]([a-zA-Z0-9_]+)['"](?:\s+of relation|\s+does not exist)/i);
  if (pgMatch) return pgMatch[1];
  if (error.code === 'PGRST204' || error.code === '42703') {
    const lower = msg.toLowerCase();
    if (lower.includes('extra_addresses')) return 'extra_addresses';
    if (lower.includes('phone2')) return 'phone2';
    if (lower.includes('updated_at')) return 'updated_at';
  }
  return null;
}

/**
 * Checks if an error returned by Supabase / PostgREST indicates a missing column (e.g. PGRST204)
 */
export function isMissingColumnError(error: any, column = 'updated_at'): boolean {
  if (!error) return false;
  if (error.code === 'PGRST204' || error.code === '42703') return true;
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase();
  return msg.includes(column.toLowerCase()) || msg.includes('pgrst204') || msg.includes('does not exist');
}

/**
 * Executes a defensive upsert to Supabase.
 * If PostgREST/Postgres rejects with PGRST204 / 42703 for any missing column (e.g. 'extra_addresses',
 * 'phone2', 'updated_at'), it iteratively strips the missing column(s) and retries.
 */
export async function safeUpsert(
  client: SupabaseClient,
  table: string,
  rows: any | any[],
  onConflict = 'id'
): Promise<{ data: any; error: any; stripped?: boolean; strippedColumns?: string[] }> {
  let currentRows = rows;
  const strippedColumns: string[] = [];
  let retriedAuth = false;

  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await client.from(table).upsert(currentRows, { onConflict });

    if (
      res.error &&
      !retriedAuth &&
      (res.error.code === '42501' ||
        String(res.error.message || '')
          .toLowerCase()
          .includes('permission denied'))
    ) {
      retriedAuth = true;
      const healed = await ensureSupabaseJwtSession();
      if (healed) {
        continue;
      }
    }

    if (!res.error) {
      if (table === 'customers' && !strippedColumns.includes('extra_addresses')) {
        const hadExtraAddr = Array.isArray(currentRows)
          ? currentRows.some(r => r && Object.prototype.hasOwnProperty.call(r, 'extra_addresses'))
          : Boolean(currentRows && Object.prototype.hasOwnProperty.call(currentRows, 'extra_addresses'));
        if (hadExtraAddr) {
          setCloudExtraAddressesUnsupported(false);
        }
      }
      return {
        data: res.data,
        error: null,
        stripped: strippedColumns.length > 0,
        strippedColumns,
      };
    }

    let missingCol = extractMissingColumnName(res.error);
    if (!missingCol && isMissingColumnError(res.error, 'updated_at') && !strippedColumns.includes('updated_at')) {
      missingCol = 'updated_at';
    }

    if (missingCol && !strippedColumns.includes(missingCol)) {
      console.warn(
        `[Defensive Supabase] Table '${table}' lacks '${missingCol}' column (${res.error.code || 'PGRST204'}). Retrying without '${missingCol}'...`
      );
      strippedColumns.push(missingCol);
      if (table === 'customers' && missingCol === 'extra_addresses') {
        setCloudExtraAddressesUnsupported(true);
      }
      currentRows = stripColumn(currentRows, missingCol);
      continue;
    }

    console.error(`[Defensive Supabase] Upsert failed for table '${table}':`, res.error);
    return {
      data: res.data,
      error: res.error,
      stripped: strippedColumns.length > 0,
      strippedColumns,
    };
  }

  return {
    data: null,
    error: { message: `Exceeded max column-stripping retries for table '${table}'` },
    stripped: strippedColumns.length > 0,
    strippedColumns,
  };
}

/**
 * Chia nhỏ dữ liệu thành các mẩu (chunks) để đẩy lên Supabase an toàn,
 * chống lỗi vượt quá kích thước payload khi có hàng nghìn dòng.
 * Sử dụng safeUpsert để tự động xử lý trường hợp Supabase thiếu updated_at (PGRST204).
 */
async function upsertInChunks(client: SupabaseClient, table: string, rows: any[], chunkSize = 500): Promise<void> {
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await safeUpsert(client, table, chunk, 'id');
    if (error) {
      throw new Error(`Lỗi đồng bộ ${table} (dòng ${i + 1}-${i + chunk.length}): ${error.message}`);
    }
  }
}

/**
 * Tải toàn bộ dữ liệu bảng từ Supabase bằng cơ chế phân trang (Pagination Loop).
 * Vượt qua giới hạn mặc định 1000 dòng của Supabase/PostgREST, mở rộng lên 20.000+ bản ghi!
 */
async function fetchTableWithPagination(
  client: SupabaseClient,
  table: string,
  maxLimit = 20000
): Promise<any[]> {
  const batchSize = 1000;
  const allRows: any[] = [];
  const seenIds = new Set<string>();
  let from = 0;

  while (from < maxLimit) {
    const to = from + batchSize - 1;
    let data: any[] | null = null;
    let lastError: any = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await client
          .from(table)
          .select('*')
          .range(from, to)
          .order('created_at', { ascending: false })
          .order('id', { ascending: true });

        if (!res.error) {
          data = res.data;
          lastError = null;
          break;
        }
        lastError = res.error;
      } catch (err) {
        lastError = err;
      }
      if (attempt < 2) {
        await new Promise(resolve => setTimeout(resolve, 400));
      }
    }

    if (lastError) {
      console.error(`Error fetching paginated data from ${table} (range ${from}-${to}):`, lastError);
      throw new Error(`Failed fetching ${table}: ${lastError.message || lastError}`);
    }
    if (!data || data.length === 0) break;

    for (const row of data) {
      if (row && row.id) {
        if (!seenIds.has(row.id)) {
          seenIds.add(row.id);
          allRows.push(row);
        }
      } else {
        allRows.push(row);
      }
    }

    if (data.length < batchSize) break;
    from += batchSize;
  }

  return allRows;
}

/**
 * Đẩy toàn bộ dữ liệu hiện tại lên Supabase (Upsert all in chunks)
 */
export const pushAllDataToCloud = async (data: {
  products: Product[];
  customers: Customer[];
  orders: Order[];
  debtPayments: DebtPayment[];
  settings: ReceiptSettings;
}): Promise<{ success: boolean; message: string }> => {
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, message: 'Chưa cấu hình hoặc kết nối Supabase!' };
  }

  try {
    // 1. Products (chunked)
    if (data.products.length > 0) {
      const pRows = data.products.map(transformProductToDb);
      await upsertInChunks(client, 'products', pRows, 500);
    }

    // 2. Customers (chunked - hỗ trợ > 10.000 khách)
    if (data.customers.length > 0) {
      const cRows = data.customers.map(transformCustomerToDb);
      await upsertInChunks(client, 'customers', cRows, 500);
    }

    // 3. Orders (chunked)
    if (data.orders.length > 0) {
      const oRows = data.orders.map(transformOrderToDb);
      await upsertInChunks(client, 'orders', oRows, 500);
    }

    // 4. Debt Payments (chunked)
    if (data.debtPayments.length > 0) {
      const dpRows = data.debtPayments.map(transformDebtPaymentToDb);
      await upsertInChunks(client, 'debt_payments', dpRows, 500);
    }

    // 5. Store Settings
    const { error: sErr } = await safeUpsert(client, 'store_settings', {
      id: 'default_settings',
      data: data.settings,
      updated_at: new Date().toISOString(),
    }, 'id');
    if (sErr) throw new Error(`Lỗi đồng bộ cài đặt: ${sErr.message}`);

    const now = new Date().toISOString();
    const config = getSupabaseConfig();
    saveSupabaseConfig({ ...config, lastSyncedAt: now });

    return {
      success: true,
      message: `Đồng bộ thành công ${data.products.length} món, ${data.customers.length} khách, ${data.orders.length} đơn hàng lên Cloud!`,
    };
  } catch (e: any) {
    return { success: false, message: e.message || 'Đồng bộ thất bại' };
  }
};

/**
 * Reconstruct any real dishes found inside order item snapshots that are missing from the product catalog.
 * Never resurrects legacy SP01-SP08 demo items or tombstoned product IDs.
 */
export function reconstructMissingProductsFromOrders(
  orders: Order[],
  existingProducts: Product[] = [],
  excludedIds: Set<string> = new Set()
): Product[] {
  const existingIds = new Set<string>();
  const existingNames = new Set<string>();
  for (const p of existingProducts || []) {
    if (!p) continue;
    if (p.id) existingIds.add(p.id);
    const norm = removeVietnameseTones((p.name || '').toLowerCase()).trim();
    if (norm) existingNames.add(norm);
  }

  const reconstructed: Product[] = [];
  const baseTs = Date.now();
  let seq = 0;

  for (const o of orders || []) {
    for (const item of o?.items || []) {
      if (!item || !item.name) continue;
      const pid = String(item.productId || '').trim();
      if (pid && (DEMO_PRODUCT_IDS.has(pid) || /^SP0[1-8]$/.test(pid) || excludedIds.has(pid))) {
        continue;
      }
      const normName = removeVietnameseTones(item.name.toLowerCase()).trim();
      if (!normName) continue;
      if ((pid && existingIds.has(pid)) || existingNames.has(normName)) {
        continue;
      }

      const assignedId =
        pid && !existingIds.has(pid)
          ? pid
          : `SP_${baseTs}_${seq}_${Math.random().toString(36).substring(2, 6)}`;
      seq++;
      const price = Number(item.price) || 0;
      const cost = Number(item.cost) || Math.round(price * 0.65);

      const newProduct: Product = {
        id: assignedId,
        name: item.name.trim(),
        category: 'Đặc sản tuyển chọn',
        unit: item.unit || 'Phần',
        price,
        cost,
        stock: 20,
        image: item.image || '🌭',
        createdAt: o.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      existingIds.add(assignedId);
      existingNames.add(normName);
      reconstructed.push(newProduct);
    }
  }

  return reconstructed;
}

export interface CloudTombstoneLedger {
  deletedProductIds: string[];
  deletedOrderIds: string[];
  deletedCustomerIds: string[];
  updatedAt: string;
}

const DEFAULT_DEMO_CUST_LIST = Array.from(DEMO_CUSTOMER_IDS);
const DEFAULT_DEMO_PROD_LIST = Array.from(DEMO_PRODUCT_IDS);

function sanitizeLedgerIds(list: any, defaults: string[] = []): string[] {
  const arr = Array.isArray(list)
    ? list.map(x => String(x || '').trim()).filter(Boolean)
    : [];
  const merged = Array.from(new Set([...defaults, ...arr]));
  return merged.length > 2000 ? merged.slice(merged.length - 2000) : merged;
}

/**
 * Fetch the shared Cloud Tombstone Ledger stored in `store_settings` (`id = 'cloud_tombstones_v1'`).
 * Ensures cross-device deletions stay deleted regardless of stale localStorage on other PCs/phones.
 */
export const fetchCloudTombstones = async (
  clientArg?: SupabaseClient | null
): Promise<CloudTombstoneLedger> => {
  const fallback: CloudTombstoneLedger = {
    deletedProductIds: DEFAULT_DEMO_PROD_LIST,
    deletedOrderIds: [],
    deletedCustomerIds: DEFAULT_DEMO_CUST_LIST,
    updatedAt: '',
  };
  const client = clientArg === undefined ? getSupabaseClient() : clientArg;
  if (!client) return fallback;

  try {
    const { data, error } = await client
      .from('store_settings')
      .select('data, updated_at')
      .eq('id', CLOUD_TOMBSTONES_ROW_ID)
      .maybeSingle();

    if (error || !data || !data.data || typeof data.data !== 'object') {
      return fallback;
    }

    const rawData: any = data.data;
    return {
      deletedProductIds: sanitizeLedgerIds(rawData.deletedProductIds, DEFAULT_DEMO_PROD_LIST),
      deletedOrderIds: sanitizeLedgerIds(rawData.deletedOrderIds, []),
      deletedCustomerIds: sanitizeLedgerIds(rawData.deletedCustomerIds, DEFAULT_DEMO_CUST_LIST),
      updatedAt: String(rawData.updatedAt || data.updated_at || ''),
    };
  } catch (e) {
    console.warn('fetchCloudTombstones error:', e);
    return fallback;
  }
};

/**
 * Append newly deleted entity IDs into the shared Cloud Tombstone Ledger (`cloud_tombstones_v1`).
 */
export const pushCloudTombstones = async (patch: {
  deletedProductIds?: string[];
  deletedOrderIds?: string[];
  deletedCustomerIds?: string[];
}): Promise<boolean> => {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const current = await fetchCloudTombstones(client);
    const nextLedger: CloudTombstoneLedger = {
      deletedProductIds: sanitizeLedgerIds(
        [...current.deletedProductIds, ...(patch.deletedProductIds || [])],
        DEFAULT_DEMO_PROD_LIST
      ),
      deletedOrderIds: sanitizeLedgerIds([...current.deletedOrderIds, ...(patch.deletedOrderIds || [])], []),
      deletedCustomerIds: sanitizeLedgerIds(
        [...current.deletedCustomerIds, ...(patch.deletedCustomerIds || [])],
        DEFAULT_DEMO_CUST_LIST
      ),
      updatedAt: new Date().toISOString(),
    };

    const { error } = await safeUpsert(
      client,
      'store_settings',
      {
        id: CLOUD_TOMBSTONES_ROW_ID,
        data: nextLedger,
        updated_at: nextLedger.updatedAt,
      },
      'id'
    );

    if (error) {
      console.warn('pushCloudTombstones error:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('pushCloudTombstones error:', e);
    return false;
  }
};

export interface CloudPullLocalInput {
  products?: Product[];
  customers?: Customer[];
  orders?: Order[];
  debtPayments?: DebtPayment[];
  excludedProductIds?: string[];
  excludedOrderIds?: string[];
  excludedCustomerIds?: string[];
  dirtyProductIds?: string[];
  dirtyOrderIds?: string[];
  dirtyCustomerIds?: string[];
}

export interface CloudPullRawSnapshot {
  products: Product[];
  customers: Customer[];
  orders: Order[];
  debtPayments: DebtPayment[];
  cloudHasExtraAddressesCol: boolean;
  cloudCustomersOk: boolean;
  cloudDebtPaymentsOk: boolean;
}

export interface CloudPullReconcileResult {
  products: Product[];
  customers: Customer[];
  orders: Order[];
  debtPayments: DebtPayment[];
  settings?: ReceiptSettings;
  cloudTombstones: CloudTombstoneLedger;
  localPreservedCount: number;
  unsyncedLocalProducts: Product[];
  unsyncedLocalOrders: Order[];
  unsyncedLocalCustomers?: Customer[];
  cloudRaw?: CloudPullRawSnapshot;
}

/**
 * Pure reconciliation engine combining authoritative Cloud state, Cloud Tombstone Ledger,
 * and genuine dirty local edits (ADR-0023). Exported for direct deterministic verification.
 */
export function reconcileCloudAndLocalPullData(params: {
  cloudProductsRaw: Product[];
  cloudCustomersRaw: Customer[];
  cloudOrdersRaw: Order[];
  cloudDebtPaymentsRaw: DebtPayment[];
  cloudHasExtraAddressesCol: boolean;
  cloudTombstones: CloudTombstoneLedger;
  cloudCustomersOk?: boolean;
  cloudDebtPaymentsOk?: boolean;
  settings?: ReceiptSettings;
  localData?: CloudPullLocalInput;
}): CloudPullReconcileResult {
  const {
    cloudProductsRaw,
    cloudCustomersRaw,
    cloudOrdersRaw,
    cloudDebtPaymentsRaw,
    cloudHasExtraAddressesCol,
    cloudTombstones,
    cloudCustomersOk = true,
    cloudDebtPaymentsOk = true,
    settings,
    localData,
  } = params;

  const excludedProdSet = new Set([
    ...DEFAULT_DEMO_PROD_LIST,
    ...(localData?.excludedProductIds || []),
    ...(cloudTombstones.deletedProductIds || []),
  ]);
  const excludedOrdSet = new Set([
    ...(localData?.excludedOrderIds || []),
    ...(cloudTombstones.deletedOrderIds || []),
  ]);
  const excludedCustSet = new Set([
    ...DEFAULT_DEMO_CUST_LIST,
    ...(localData?.excludedCustomerIds || []),
    ...(cloudTombstones.deletedCustomerIds || []),
  ]);

  const cloudProducts = (cloudProductsRaw || []).filter(
    p => p && p.id && !DEMO_PRODUCT_IDS.has(p.id) && !excludedProdSet.has(p.id)
  );
  const cloudCustomers = (cloudCustomersRaw || []).filter(
    c => c && c.id && (c.id === 'KH01' || !excludedCustSet.has(c.id))
  );
  const cloudOrders = (cloudOrdersRaw || []).filter(
    o => o && o.id && !excludedOrdSet.has(o.id)
  );
  const cloudDebtPayments = cloudDebtPaymentsRaw || [];

  let finalProducts = cloudProducts;
  let finalCustomers = cloudCustomersOk ? cloudCustomers : (localData?.customers || []);
  let finalOrders = cloudOrders;
  let finalDebtPayments = cloudDebtPaymentsOk ? cloudDebtPayments : (localData?.debtPayments || []);
  let localPreservedCount = 0;
  let unsyncedLocalProducts: Product[] = [];
  let unsyncedLocalOrders: Order[] = [];
  let unsyncedLocalCustomers: Customer[] = [];

  if (localData) {
    if (localData.products && localData.products.length > 0) {
      const cleanLocalProds = localData.products.filter(
        p => p && p.id && !DEMO_PRODUCT_IDS.has(p.id) && !excludedProdSet.has(p.id)
      );
      const useDirtyGating = localData.dirtyProductIds !== undefined && cloudProducts.length > 0;
      const dirtyProdSet = new Set(localData.dirtyProductIds || []);
      const cloudProdIdSet = new Set(cloudProducts.map(p => p.id));

      const eligibleLocalProds = useDirtyGating
        ? cleanLocalProds.filter(p => cloudProdIdSet.has(p.id) || dirtyProdSet.has(p.id))
        : cleanLocalProds;

      const pMerge = mergeProductsWithConflictResolution(eligibleLocalProds, cloudProducts);
      if (useDirtyGating) {
        finalProducts = pMerge.merged;
      } else {
        // Legacy anti-shrink guard when dirty tracking isn't provided
        finalProducts = pMerge.merged.length >= eligibleLocalProds.length ? pMerge.merged : eligibleLocalProds;
      }
      unsyncedLocalProducts = pMerge.localPreserved;
      localPreservedCount += pMerge.localPreserved.length;
    }

    if (localData.customers && localData.customers.length > 0 && cloudCustomersOk) {
      const cleanLocalCustomers = localData.customers.filter(
        c => c && c.id && (c.id === 'KH01' || !excludedCustSet.has(c.id))
      );
      const useDirtyCustGating = localData.dirtyCustomerIds !== undefined && cloudCustomers.length > 0;
      const dirtyCustSet = new Set(localData.dirtyCustomerIds || []);
      const cloudCustIdSet = new Set(cloudCustomers.map(c => c.id));

      const eligibleLocalCustomers = useDirtyCustGating
        ? cleanLocalCustomers.filter(c => cloudCustIdSet.has(c.id) || dirtyCustSet.has(c.id))
        : cleanLocalCustomers;

      const cMerge = mergeCustomersWithConflictResolution(eligibleLocalCustomers, cloudCustomers, {
        preserveLocalExtraAddressesWhenCloudLacksColumn: !cloudHasExtraAddressesCol,
      });
      finalCustomers = cMerge.merged;
      unsyncedLocalCustomers = cMerge.localPreserved;
      localPreservedCount += cMerge.localPreserved.length;
    }

    if (localData.orders && localData.orders.length > 0) {
      const cleanLocalOrders = localData.orders.filter(o => o && o.id && !excludedOrdSet.has(o.id));
      const useDirtyOrderGating = localData.dirtyOrderIds !== undefined && cloudOrders.length > 0;
      const dirtyOrdSet = new Set(localData.dirtyOrderIds || []);
      const cloudOrderMap = new Map(cloudOrders.map(o => [o.id, o]));

      const eligibleLocalOrders = useDirtyOrderGating
        ? cleanLocalOrders.filter(o => cloudOrderMap.has(o.id) || dirtyOrdSet.has(o.id))
        : cleanLocalOrders;

      const unsyncedOrders = eligibleLocalOrders.filter(o => {
        const cloudO = cloudOrderMap.get(o.id);
        if (!cloudO) return true;
        return getEntityTimestamp(o) > getEntityTimestamp(cloudO);
      });
      finalOrders = mergeOrders(eligibleLocalOrders, cloudOrders);
      unsyncedLocalOrders = unsyncedOrders;
      localPreservedCount += unsyncedOrders.length;
    }

    if (localData.debtPayments && localData.debtPayments.length > 0 && cloudDebtPaymentsOk) {
      finalDebtPayments = mergeDebtPayments(localData.debtPayments, cloudDebtPayments);
    }
  }

  if (cloudProducts.length === 0) {
    const reconstructed = reconstructMissingProductsFromOrders(finalOrders, finalProducts, excludedProdSet);
    if (reconstructed.length > 0) {
      finalProducts = [...finalProducts, ...reconstructed];
      unsyncedLocalProducts = [...unsyncedLocalProducts, ...reconstructed];
    }
  }

  return {
    products: finalProducts,
    customers: finalCustomers,
    orders: finalOrders,
    debtPayments: finalDebtPayments,
    settings,
    cloudTombstones,
    localPreservedCount,
    unsyncedLocalProducts,
    unsyncedLocalOrders,
    unsyncedLocalCustomers,
  };
}

/**
 * Tải toàn bộ dữ liệu từ Supabase về kèm cơ chế giải quyết xung đột (ADR-0008 & ADR-0023)
 * Sử dụng fetchTableWithPagination để vượt qua giới hạn 1000 dòng của Supabase.
 */
export const pullAllDataFromCloud = async (
  localData?: CloudPullLocalInput
): Promise<CloudPullReconcileResult | null> => {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    // Silent background JWT auto-heal: if browser has an active POS session from before RLS lock,
    // transparently acquire a Supabase Auth JWT so the customer/admin never sees an error or login prompt.
    await ensureSupabaseJwtSession();

    let customersOk = true;
    let debtPaymentsOk = true;

    const [pData, cData, oData, dpData, sRes, cloudTombstones] = await Promise.all([
      fetchTableWithPagination(client, 'products', 20000),
      fetchTableWithPagination(client, 'customers', 20000).catch(err => {
        customersOk = false;
        console.warn('Customers pull fault-isolated:', err);
        return [] as any[];
      }),
      fetchTableWithPagination(client, 'orders', 20000),
      fetchTableWithPagination(client, 'debt_payments', 20000).catch(err => {
        debtPaymentsOk = false;
        console.warn('Debt payments pull fault-isolated:', err);
        return [] as any[];
      }),
      Promise.resolve(client.from('store_settings').select('*').eq('id', 'default_settings').maybeSingle()).catch(() => ({
        data: null,
        error: null,
      })),
      fetchCloudTombstones(client),
    ]);

    const cloudProducts = pData.map(transformProductFromDb);
    const cloudCustomers = cData.map(transformCustomerFromDb);
    const cloudOrders = oData.map(transformOrderFromDb);
    const cloudDebtPayments = dpData.map(transformDebtPaymentFromDb);

    // Detect if Cloud `customers` table already has `extra_addresses` column
    const cloudHasExtraAddressesCol =
      cData.length > 0 && Object.prototype.hasOwnProperty.call(cData[0], 'extra_addresses');
    if (cData.length > 0) {
      setCloudExtraAddressesUnsupported(!cloudHasExtraAddressesCol);
    }

    return {
      ...reconcileCloudAndLocalPullData({
        cloudProductsRaw: cloudProducts,
        cloudCustomersRaw: cloudCustomers,
        cloudOrdersRaw: cloudOrders,
        cloudDebtPaymentsRaw: cloudDebtPayments,
        cloudHasExtraAddressesCol,
        cloudTombstones,
        cloudCustomersOk: customersOk,
        cloudDebtPaymentsOk: debtPaymentsOk,
        settings: (sRes as any)?.data?.data as ReceiptSettings | undefined,
        localData,
      }),
      cloudRaw: {
        products: cloudProducts,
        customers: cloudCustomers,
        orders: cloudOrders,
        debtPayments: cloudDebtPayments,
        cloudHasExtraAddressesCol,
        cloudCustomersOk: customersOk,
        cloudDebtPaymentsOk: debtPaymentsOk,
      },
    };
  } catch (e) {
    console.error('Failed to pull data from Supabase:', e);
    return null;
  }
};

export interface ProductStockAdjustmentResult {
  productId: string;
  success: boolean;
  newStock?: number;
  method?: 'rpc' | 'fallback';
}

/**
 * Điều chỉnh tồn kho nguyên tử (Atomic Stock Adjustment - ADR-0008)
 * Gọi hàm SQL RPC 'adjust_product_stock' trên Supabase để ngăn chặn Race Condition
 * khi nhiều thiết bị (PC quầy & ĐT chủ) tạo đơn đồng thời.
 * Tự động kích hoạt cơ chế Fallback (đọc tồn kho Cloud + tính delta + ghi lại) nếu RPC chưa được tạo.
 */
export const cloudAdjustProductStock = async (
  productId: string,
  delta: number
): Promise<{ success: boolean; newStock?: number; method?: 'rpc' | 'fallback' }> => {
  if (!productId) return { success: false };
  const client = getSupabaseClient();
  if (!client) return { success: false };

  try {
    // 1. Thử gọi hàm RPC adjust_product_stock nguyên tử trên Supabase
    const { data, error } = await client.rpc('adjust_product_stock', {
      p_id: productId,
      p_delta: delta,
    });

    if (!error && data !== null && data !== undefined) {
      return { success: true, newStock: Number(data), method: 'rpc' };
    }

    console.warn('RPC adjust_product_stock chưa khả dụng hoặc lỗi, kích hoạt local delta fallback:', error?.message);

    // 2. Fallback: Đọc tồn kho hiện tại trên Cloud, tính delta và ghi lại kèm updated_at
    const { data: currentData, error: fetchErr } = await client
      .from('products')
      .select('stock')
      .eq('id', productId)
      .maybeSingle();

    if (!fetchErr && currentData) {
      const currentStock = Number(currentData.stock) || 0;
      const updatedStock = calculateStockDelta(currentStock, delta);
      const now = new Date().toISOString();

      let { error: updateErr } = await client
        .from('products')
        .update({ stock: updatedStock, updated_at: now })
        .eq('id', productId);

      if (updateErr && isMissingColumnError(updateErr, 'updated_at')) {
        const retryRes = await client
          .from('products')
          .update({ stock: updatedStock })
          .eq('id', productId);
        updateErr = retryRes.error;
      }

      if (!updateErr) {
        return { success: true, newStock: updatedStock, method: 'fallback' };
      }
    }

    return { success: false };
  } catch (e) {
    console.error('cloudAdjustProductStock error:', e);
    return { success: false };
  }
};

/**
 * Điều chỉnh tồn kho hàng loạt nguyên tử cho giỏ hàng nhiều món
 */
export const cloudAdjustProductsStockBatch = async (
  adjustments: Array<{ productId: string; delta: number }>
): Promise<ProductStockAdjustmentResult[]> => {
  const results: ProductStockAdjustmentResult[] = [];
  for (const adj of adjustments) {
    const res = await cloudAdjustProductStock(adj.productId, adj.delta);
    results.push({
      productId: adj.productId,
      success: res.success,
      newStock: res.newStock,
      method: res.method,
    });
  }
  return results;
};

// Single item sync helpers
export const cloudSyncProduct = async (p: Product): Promise<boolean> => {
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { error } = await safeUpsert(client, 'products', transformProductToDb(p));
    if (error) {
      console.error('cloudSyncProduct error:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.error('cloudSyncProduct error:', e);
    return false;
  }
};

export const cloudDeleteProduct = async (id: string): Promise<{ success: boolean }> => {
  const cleanId = String(id || '').trim();
  if (!cleanId) return { success: true };
  const client = getSupabaseClient();
  if (!client) return { success: false };
  try {
    const { error } = await client.from('products').delete().eq('id', cleanId);
    if (error) {
      console.error('cloudDeleteProduct error:', error);
      return { success: false };
    }
    return { success: true };
  } catch (e) {
    console.error('cloudDeleteProduct error:', e);
    return { success: false };
  }
};

export const cloudDeleteProductsBatch = async (
  ids: string[]
): Promise<{ success: boolean; deletedCount: number; chunksCount: number; error?: any }> => {
  const cleanIds = Array.from(new Set((ids || []).map(id => String(id || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return { success: true, deletedCount: 0, chunksCount: 0 };
  const client = getSupabaseClient();
  if (!client) return { success: false, deletedCount: 0, chunksCount: 0 };
  return executeChunkedTableDelete(client, 'products', cleanIds, 100);
};

export const cloudSyncCustomer = async (c: Customer): Promise<boolean> => {
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { error } = await safeUpsert(client, 'customers', transformCustomerToDb(c));
    if (error) {
      console.error('cloudSyncCustomer error:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.error('cloudSyncCustomer error:', e);
    return false;
  }
};

export const cloudDeleteCustomer = async (id: string): Promise<{ success: boolean }> => {
  const cleanId = String(id || '').trim();
  if (!cleanId) return { success: true };
  const client = getSupabaseClient();
  if (!client) return { success: false };
  try {
    const { error } = await client.from('customers').delete().eq('id', cleanId);
    if (error) {
      console.error('cloudDeleteCustomer error:', error);
      return { success: false };
    }
    return { success: true };
  } catch (e) {
    console.error('cloudDeleteCustomer error:', e);
    return { success: false };
  }
};

export const executeChunkedTableDelete = async (
  client: SupabaseClient,
  table: string,
  ids: string[],
  chunkSize = 100
): Promise<{ success: boolean; deletedCount: number; chunksCount: number; error?: any }> => {
  const uniqueIds = Array.from(new Set((ids || []).map(id => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { success: true, deletedCount: 0, chunksCount: 0 };
  }
  const safeChunkSize = Math.max(1, Math.floor(chunkSize || 100));
  let deletedCount = 0;
  let chunksCount = 0;
  try {
    for (let i = 0; i < uniqueIds.length; i += safeChunkSize) {
      const chunk = uniqueIds.slice(i, i + safeChunkSize);
      chunksCount++;
      const { error } = await client.from(table).delete().in('id', chunk);
      if (error) {
        console.error(`cloudDeleteBatch(${table}) error (chunk ${i}-${i + chunk.length}):`, error);
        return { success: false, deletedCount, chunksCount, error };
      }
      deletedCount += chunk.length;
    }
    return { success: true, deletedCount, chunksCount };
  } catch (e) {
    console.error(`cloudDeleteBatch(${table}) error:`, e);
    return { success: false, deletedCount, chunksCount, error: e };
  }
};

export const executeChunkedCustomerDelete = async (
  client: SupabaseClient,
  ids: string[],
  chunkSize = 100
): Promise<{ success: boolean; deletedCount: number; chunksCount: number; error?: any }> => {
  return executeChunkedTableDelete(client, 'customers', ids, chunkSize);
};

export const cloudDeleteCustomersBatch = async (
  ids: string[],
  chunkSize = 100
): Promise<{ success: boolean; deletedCount: number; error?: any }> => {
  const uniqueIds = Array.from(new Set((ids || []).map(id => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { success: true, deletedCount: 0 };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, deletedCount: 0 };
  }
  const res = await executeChunkedCustomerDelete(client, uniqueIds, chunkSize);
  return { success: res.success, deletedCount: res.deletedCount, error: res.error };
};

// Batch items sync helpers
export const cloudSyncProductsBatch = async (products: Product[]): Promise<boolean> => {
  if (products.length === 0) return true;
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const pRows = products.map(transformProductToDb);
    await upsertInChunks(client, 'products', pRows, 500);
    return true;
  } catch (e) {
    console.error('cloudSyncProductsBatch error:', e);
    return false;
  }
};

export const cloudSyncCustomersBatch = async (customers: Customer[]): Promise<boolean> => {
  if (customers.length === 0) return true;
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const cRows = customers.map(transformCustomerToDb);
    await upsertInChunks(client, 'customers', cRows, 500);
    return true;
  } catch (e) {
    console.error('cloudSyncCustomersBatch error:', e);
    return false;
  }
};

export const cloudSyncOrdersBatch = async (orders: Order[]): Promise<boolean> => {
  if (orders.length === 0) return true;
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const oRows = orders.map(transformOrderToDb);
    await upsertInChunks(client, 'orders', oRows, 500);
    return true;
  } catch (e) {
    console.error('cloudSyncOrdersBatch error:', e);
    return false;
  }
};

export const cloudSyncOrder = async (o: Order): Promise<boolean> => {
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { error } = await safeUpsert(client, 'orders', transformOrderToDb(o));
    if (error) {
      console.error('cloudSyncOrder error:', error);
      return false;
    }
    return true;
  } catch (e) {
    console.error('cloudSyncOrder error:', e);
    return false;
  }
};

export const cloudDeleteOrder = async (id: string): Promise<{ success: boolean }> => {
  const cleanId = String(id || '').trim();
  if (!cleanId) return { success: true };
  const client = getSupabaseClient();
  if (!client) return { success: false };
  try {
    const { error } = await client.from('orders').delete().eq('id', cleanId);
    if (error) {
      console.error('cloudDeleteOrder error:', error);
      return { success: false };
    }
    return { success: true };
  } catch (e) {
    console.error('cloudDeleteOrder error:', e);
    return { success: false };
  }
};

export const cloudDeleteOrdersBatch = async (
  ids: string[]
): Promise<{ success: boolean; deletedCount: number; chunksCount: number; error?: any }> => {
  const cleanIds = Array.from(new Set((ids || []).map(id => String(id || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return { success: true, deletedCount: 0, chunksCount: 0 };
  const client = getSupabaseClient();
  if (!client) return { success: false, deletedCount: 0, chunksCount: 0 };
  return executeChunkedTableDelete(client, 'orders', cleanIds, 100);
};

export const cloudSyncDebtPayment = async (dp: DebtPayment) => {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await safeUpsert(client, 'debt_payments', transformDebtPaymentToDb(dp));
    if (error) console.error('cloudSyncDebtPayment error:', error);
  } catch (e) {
    console.error('cloudSyncDebtPayment error:', e);
  }
};

export const cloudSyncDebtPaymentsBatch = async (debtPayments: DebtPayment[]) => {
  const client = getSupabaseClient();
  if (!client || debtPayments.length === 0) return;
  try {
    const dpRows = debtPayments.map(transformDebtPaymentToDb);
    await upsertInChunks(client, 'debt_payments', dpRows, 500);
  } catch (e) {
    console.error('cloudSyncDebtPaymentsBatch error:', e);
  }
};

export const cloudSyncSettings = async (s: ReceiptSettings) => {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await safeUpsert(client, 'store_settings', {
      id: 'default_settings',
      data: s,
      updated_at: new Date().toISOString(),
    });
    if (error) console.error('cloudSyncSettings error:', error);
  } catch (e) {
    console.error('cloudSyncSettings error:', e);
  }
};

const fetchAuthConfigById = async (
  rowId: string,
  clientArg?: SupabaseClient | null
): Promise<StoreAuthConfig | null> => {
  const client = clientArg === undefined ? getSupabaseClient() : clientArg;
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('store_settings')
      .select('data, updated_at')
      .eq('id', rowId)
      .maybeSingle();

    if (error || !data || !data.data || typeof data.data !== 'object') {
      return null;
    }

    const raw: any = data.data;
    if (typeof raw.username !== 'string' || typeof raw.passwordHash !== 'string') {
      return null;
    }

    return {
      requireSignIn: raw.requireSignIn !== false,
      username: raw.username,
      passwordHash: raw.passwordHash,
      salt: String(raw.salt || 'mxc_salt_v1'),
      sessionTtlDays: Number(raw.sessionTtlDays) || 30,
      updatedAt: String(raw.updatedAt || data.updated_at || ''),
    };
  } catch (e) {
    console.warn(`fetchAuthConfigById(${rowId}) error:`, e);
    return null;
  }
};

const pushAuthConfigById = async (
  rowId: string,
  config: StoreAuthConfig,
  clientArg?: SupabaseClient | null
): Promise<boolean> => {
  const client = clientArg === undefined ? getSupabaseClient() : clientArg;
  if (!client) return false;

  try {
    const { error } = await safeUpsert(
      client,
      'store_settings',
      {
        id: rowId,
        data: config,
        updated_at: config.updatedAt || new Date().toISOString(),
      },
      'id'
    );
    if (error) {
      console.warn(`pushAuthConfigById(${rowId}) error:`, error);
      return false;
    }
    return true;
  } catch (e) {
    console.warn(`pushAuthConfigById(${rowId}) error:`, e);
    return false;
  }
};

export const fetchStoreAuthConfig = (clientArg?: SupabaseClient | null) =>
  fetchAuthConfigById(STORE_AUTH_CONFIG_ROW_ID, clientArg);

export const pushStoreAuthConfig = (config: StoreAuthConfig, clientArg?: SupabaseClient | null) =>
  pushAuthConfigById(STORE_AUTH_CONFIG_ROW_ID, config, clientArg);

export const fetchAdminAuthConfig = (clientArg?: SupabaseClient | null) =>
  fetchAuthConfigById(ADMIN_AUTH_CONFIG_ROW_ID, clientArg);

export const pushAdminAuthConfig = (config: StoreAuthConfig, clientArg?: SupabaseClient | null) =>
  pushAuthConfigById(ADMIN_AUTH_CONFIG_ROW_ID, config, clientArg);

/**
 * Authenticate against real Supabase Auth (`signInWithPassword`) mapping short POS usernames
 * like `mexucxich` / `admin` to canonical POS emails.
 */
export const signInWithSupabaseUsernamePassword = async (
  usernameOrEmail: string,
  password: string
): Promise<{
  success: boolean;
  email?: string;
  role?: StoreRole;
  expiresAt?: string;
  errorMessage?: string;
}> => {
  const client = getSupabaseClient();
  const email = normalizeUsernameToEmail(usernameOrEmail);
  if (!client || !email || !password) {
    return { success: false, errorMessage: 'Missing credentials or Supabase client' };
  }

  try {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data?.session || !data?.user) {
      return { success: false, errorMessage: error?.message || 'Invalid login credentials' };
    }
    const role = inferRoleFromUsernameOrMetadata(
      email,
      data.user.app_metadata?.role as string | undefined
    );
    const expiresAt = data.session.expires_at
      ? new Date(data.session.expires_at * 1000).toISOString()
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    return {
      success: true,
      email: data.user.email || email,
      role,
      expiresAt,
    };
  } catch (e: any) {
    return { success: false, errorMessage: e?.message || 'Auth network error' };
  }
};

export const signOutSupabaseAuth = async (): Promise<void> => {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.auth.signOut();
  } catch {
    // ignore signOut errors
  }
};

export const updateOwnSupabasePassword = async (
  newPassword: string
): Promise<{ success: boolean; message: string }> => {
  const client = getSupabaseClient();
  if (!client || !newPassword || newPassword.length < 6) {
    return { success: false, message: 'Mật khẩu cần tối thiểu 6 ký tự.' };
  }
  try {
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData?.session) {
      return { success: false, message: 'Chưa có phiên Supabase Auth' };
    }
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) {
      return { success: false, message: error.message };
    }
    return { success: true, message: 'Đã cập nhật mật khẩu trên Supabase Auth!' };
  } catch (e: any) {
    return { success: false, message: e?.message || 'Lỗi cập nhật mật khẩu' };
  }
};

/**
 * Invoke the `create-store-user` Supabase Edge Function as an Admin to create
 * new staff/owner accounts or reset user passwords without touching Supabase Dashboard.
 */
export const adminCreateOrUpdateStoreUser = async (params: {
  username: string;
  password: string;
  role: StoreRole;
  mode?: 'create_or_update' | 'update_password';
}): Promise<{ success: boolean; message: string; needsEdgeDeploy?: boolean }> => {
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, message: 'Không kết nối được Supabase.' };
  }
  try {
    const { data, error } = await client.functions.invoke('create-store-user', {
      body: {
        username: params.username.trim().toLowerCase(),
        password: params.password,
        role: params.role,
        mode: params.mode || 'create_or_update',
      },
    });
    if (error) {
      const msg = String(error.message || error);
      const isMissingFn =
        msg.includes('404') ||
        msg.includes('FunctionsHttpError') ||
        msg.includes('Failed to send a request');
      return {
        success: false,
        needsEdgeDeploy: isMissingFn,
        message: isMissingFn
          ? 'Edge Function `create-store-user` chưa được deploy lên Supabase. Mở hướng dẫn 1-bước bên dưới để kích hoạt tính năng tạo user tự động.'
          : `Lỗi Edge Function: ${msg}`,
      };
    }
    if (data?.error) {
      return { success: false, message: String(data.error) };
    }
    return {
      success: true,
      message:
        data?.action === 'created'
          ? `Đã tạo tài khoản "${params.username}" (${params.role}) thành công!`
          : `Đã cập nhật mật khẩu & quyền cho "${params.username}"!`,
    };
  } catch (e: any) {
    return {
      success: false,
      needsEdgeDeploy: true,
      message: e?.message || 'Không gọi được Edge Function create-store-user.',
    };
  }
};

const LEGACY_CRED_CACHE_KEY = 'mxc_auth_cred_cache_v1';

export const hasActiveSupabaseAuthSession = async (): Promise<boolean> => {
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { data } = await client.auth.getSession();
    return Boolean(data?.session?.access_token);
  } catch {
    return false;
  }
};

/**
 * Verify or refresh the active Supabase Auth JWT session without relying on any hardcoded
 * default passwords or client-side plaintext credential cache.
 */
export const ensureSupabaseJwtSession = async (): Promise<boolean> => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LEGACY_CRED_CACHE_KEY);
    }
  } catch {
    // ignore storage errors
  }

  if (await hasActiveSupabaseAuthSession()) {
    return true;
  }

  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { data, error } = await client.auth.refreshSession();
    return !error && Boolean(data?.session?.access_token);
  } catch {
    return false;
  }
};

/**
 * Subscribe to Supabase Realtime Postgres Changes across public tables so remote writes
 * trigger near-instant incremental cloud reconciliation without full reload.
 */
export const subscribeToCloudRealtimeChanges = (
  onRemoteChange: (table: string) => void
): (() => void) => {
  const client = getSupabaseClient();
  if (!client) return () => {};

  try {
    const channel = client
      .channel('mxc-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public' },
        (payload: any) => {
          if (payload?.table) {
            onRemoteChange(String(payload.table));
          }
        }
      )
      .subscribe();

    return () => {
      try {
        client.removeChannel(channel);
      } catch {
        // Ignore cleanup errors
      }
    };
  } catch (e) {
    console.warn('subscribeToCloudRealtimeChanges error:', e);
    return () => {};
  }
};

export const SUPABASE_SCHEMA_SQL = `-- MEXUCXICH CUISINE - SUPABASE SCHEMA (ADR-0006 & ADR-0008)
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

create table if not exists store_settings (
  id text primary key default 'default_settings',
  data jsonb not null,
  updated_at timestamptz default now()
);

-- Đảm bảo tương thích ngược: Bổ sung cột mới nếu bảng đã tồn tại từ trước
alter table customers add column if not exists extra_addresses jsonb default '[]'::jsonb;
alter table customers add column if not exists phone2 text;
alter table products add column if not exists updated_at timestamptz default now();
alter table customers add column if not exists updated_at timestamptz default now();
alter table orders add column if not exists updated_at timestamptz default now();
alter table debt_payments add column if not exists updated_at timestamptz default now();
alter table store_settings add column if not exists updated_at timestamptz default now();
notify pgrst, 'reload schema';

-- Hàm điều chỉnh tồn kho nguyên tử (Atomic Stock Adjustment - ADR-0008)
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

-- Tạo sẵn 2 tài khoản Supabase Auth: mexucxich (Chủ quán) & admin (Quản trị)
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

do $$
begin
  begin alter publication supabase_realtime add table public.products; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.customers; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.orders; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.debt_payments; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.store_settings; exception when duplicate_object then null; end;
end $$;

-- HỆ THỐNG ĐẶT ĐỒ TẾT CÔNG KHAI & QUẢN LÝ ĐƠN TẾT (ADR-0026)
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
`;
