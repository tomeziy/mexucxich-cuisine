import type { Customer, Order, OrderItem } from '../types/index.ts';
import type {
  TetDeliveryDateOption,
  TetDeliveryMethod,
  TetMenuItem,
  TetPreorder,
  TetPriceTier,
  TetStoreConfig,
} from '../types/tet.ts';
import { formatDisplayQty } from './format.ts';
import { isPhoneMatching, normalizeVietnamesePhone } from './excel.ts';
import { removeVietnameseTones } from './vietnamese.ts';

export function isDecimalTetUnit(unit: string, dishName?: string): boolean {
  const cleanName = removeVietnameseTones(String(dishName || '').toLowerCase());
  // Explicitly enforce whole-set (1kg integer) ordering for #42 Ức gà nấu chậm mix 5 vị
  if (cleanName.includes('uc ga')) return false;
  const cleanUnit = String(unit || '').trim().toLowerCase();
  if (cleanUnit === 'kg') return true;
  return cleanName.includes('aukobe') || cleanName.includes('luon ngong');
}

export function getDeliveryMethodLabel(method?: TetDeliveryMethod): string {
  if (method === 'pickup_doi_can') return 'Tự qua lấy tại Đội Cấn';
  if (method === 'pickup_long_bien') return 'Tự qua lấy tại Long Biên';
  return 'Giao tận nơi';
}

export function isPickupDeliveryMethod(method?: TetDeliveryMethod): boolean {
  return method === 'pickup_doi_can' || method === 'pickup_long_bien';
}

export function getFreeShipProgress(
  subtotal: number,
  threshold = 2000000
): {
  threshold: number;
  isFreeShip: boolean;
  remaining: number;
  progressPercent: number;
} {
  const target = Math.max(0, Number(threshold) || 2000000);
  const current = Math.max(0, Math.round(Number(subtotal) || 0));
  const remaining = Math.max(0, target - current);
  const isFreeShip = target > 0 && current >= target;
  const progressPercent =
    target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 100;
  return { threshold: target, isFreeShip, remaining, progressPercent };
}

export function generateTetEditToken(): string {
  const chars = 'abcdef0123456789';
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
  let token = '';
  for (let i = 0; i < 32; i++) {
    token += chars[Math.floor(Math.random() * chars.length)];
  }
  return token;
}

export function getTetDishThumbnailUrl(imageUrl: string): string {
  const clean = String(imageUrl || '').trim();
  if (!clean) return '';
  if (!clean.includes('/tet-menu-images/dishes/')) return clean;
  if (/_thumb\.webp(\?.*)?$/i.test(clean)) return clean;
  if (/\.webp(\?.*)?$/i.test(clean)) {
    return clean.replace(/\.webp(\?.*)?$/i, '_thumb.webp$1');
  }
  return clean;
}

export function isLegacyNonWebpTetStorageImage(imageUrl: string): boolean {
  const clean = String(imageUrl || '').trim();
  if (!clean.includes('/tet-menu-images/dishes/')) return false;
  return !/\.webp(\?.*)?$/i.test(clean);
}

export function getEffectiveTetItemPrice(
  item: Pick<TetMenuItem, 'preorderPrice' | 'tetPrice' | 'variants'>,
  tier: TetPriceTier,
  variantId?: string
): number {
  if (variantId && Array.isArray(item.variants) && item.variants.length > 0) {
    const matched = item.variants.find(v => v.id === variantId);
    if (matched) {
      return tier === 'tet' ? Number(matched.tetPrice) || 0 : Number(matched.preorderPrice) || 0;
    }
  }
  return tier === 'tet' ? Number(item.tetPrice) || 0 : Number(item.preorderPrice) || 0;
}

export function generateTetOrderCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const timeTag = Math.floor(Date.now() / 1000)
    .toString(36)
    .slice(-2)
    .toUpperCase();
  let rand = '';
  for (let i = 0; i < 4; i++) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  return `TET27-${timeTag}${rand}`;
}

/**
 * Clipboard copy helper with automatic textarea + execCommand fallback for iOS/Messenger WebViews
 * where navigator.clipboard.writeText may be restricted.
 */
export async function copyTextReliable(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(copied);
  } catch {
    return false;
  }
}

export function calculateTetDeposit(
  subtotal: number,
  depositPercent: number,
  preference: 'deposit' | 'full' | 'cod'
): number {
  const cleanTotal = Math.max(0, Math.round(Number(subtotal) || 0));
  if (cleanTotal === 0 || preference === 'cod') return 0;
  if (preference === 'full') return cleanTotal;
  const pct = Math.max(0, Math.min(100, Number(depositPercent) || 0));
  if (pct === 0) return 0;
  if (pct === 100) return cleanTotal;
  return Math.round((cleanTotal * pct) / 100 / 1000) * 1000;
}

export function buildTetVietQrUrl(
  config: Pick<TetStoreConfig, 'bankCode' | 'bankAccount' | 'bankAccountName'>,
  amount: number,
  orderCode: string,
  customerName?: string
): string {
  const bankCode = String(config.bankCode || '').trim();
  const bankAccount = String(config.bankAccount || '').trim();
  if (!bankCode || !bankAccount) return '';

  const cleanAmount = Math.max(0, Math.round(Number(amount) || 0));
  const rawName = String(customerName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 24);
  const addInfo = rawName ? `${orderCode} ${rawName}` : orderCode;

  const params = new URLSearchParams();
  if (cleanAmount > 0) {
    params.set('amount', String(cleanAmount));
  }
  params.set('addInfo', addInfo);
  if (config.bankAccountName) {
    params.set('accountName', config.bankAccountName);
  }

  return `https://img.vietqr.io/image/${encodeURIComponent(bankCode)}-${encodeURIComponent(bankAccount)}-compact2.png?${params.toString()}`;
}

function formatMoneyPlain(amount: number): string {
  return `${Math.round(Number(amount) || 0).toLocaleString('vi-VN')}đ`;
}

export function formatTetBillForMessenger(
  order: TetPreorder,
  config?: Pick<TetStoreConfig, 'hotline' | 'freeShipThreshold' | 'shipPolicyNote'>
): string {
  const method = order.deliveryMethod || 'delivery';
  const isPickup = isPickupDeliveryMethod(method);
  const freeThreshold =
    config?.freeShipThreshold && Number(config.freeShipThreshold) > 0
      ? Number(config.freeShipThreshold)
      : 2000000;
  const freeShip = getFreeShipProgress(order.subtotal, freeThreshold);

  const lines: string[] = [
    `ĐƠN ĐẶT ĐỒ TẾT 2027 - #${order.id}`,
    `Khách hàng: ${order.customerName}`,
    `SĐT: ${order.customerPhone}`,
    isPickup
      ? `Hình thức: ${getDeliveryMethodLabel(method)} (giờ giấc thống nhất riêng với shop)`
      : `Địa chỉ: ${order.customerAddress}`,
    isPickup
      ? `Ngày lấy dự kiến: ${order.deliveryDateLunar} (${order.deliveryDateSolar})`
      : `Ngày giao: ${order.deliveryDateLunar} (${order.deliveryDateSolar}) - ${order.deliveryTimeSlot}`,
    `------------------------`,
  ];

  for (const item of order.items) {
    const unitAlreadyHasVariant =
      item.variantLabel &&
      item.unit &&
      item.unit.toLowerCase().includes(item.variantLabel.toLowerCase());
    const variantSuffix =
      item.variantLabel && !unitAlreadyHasVariant ? ` (${item.variantLabel})` : '';
    lines.push(
      `- ${item.name}${variantSuffix} [${item.unit}]: ${formatDisplayQty(item.qty)} x ${formatMoneyPlain(item.unitPrice)} = ${formatMoneyPlain(item.lineTotal)}`
    );
    if (item.note) {
      lines.push(`  Ghi chú món: ${item.note}`);
    }
  }

  lines.push(`------------------------`);
  lines.push(`Tổng tiền hàng: ${formatMoneyPlain(order.subtotal)}`);

  if (freeShip.isFreeShip) {
    lines.push(`Vận chuyển: Đủ điều kiện FREESHIP (đơn từ ${formatMoneyPlain(freeShip.threshold)})`);
  } else {
    lines.push(
      `Vận chuyển: Chưa gồm phí ship (cần mua thêm ${formatMoneyPlain(freeShip.remaining)} để freeship; 30k 5 quận nội thành cũ & Long Biên / 40k các quận còn lại, shop chốt riêng sau)`
    );
  }

  if (order.note) {
    lines.push(`Ghi chú đơn: ${order.note}`);
  }

  return lines.join('\n');
}

export interface DailyCustomerSummaryRow {
  lunar: string;
  solar: string;
  weekday: string;
  note?: string;
  orderCount: number;
  uniqueCustomerCount: number;
  deliveryCount: number;
  pickupCount: number;
  totalRevenue: number;
  totalItemQty: number;
}

export function aggregateDailyCustomerSummary(
  orders: TetPreorder[],
  deliveryDates: TetDeliveryDateOption[]
): DailyCustomerSummaryRow[] {
  const dateMeta = new Map<string, { solar: string; weekday: string; note?: string; index: number }>();
  (deliveryDates || []).forEach((d, idx) => {
    dateMeta.set(d.lunar, {
      solar: d.solar,
      weekday: d.weekday,
      note: d.note,
      index: idx,
    });
  });

  const bucket = new Map<
    string,
    {
      solar: string;
      orderCount: number;
      customers: Set<string>;
      deliveryCount: number;
      pickupCount: number;
      totalRevenue: number;
      totalItemQty: number;
    }
  >();

  for (const d of deliveryDates || []) {
    bucket.set(d.lunar, {
      solar: d.solar,
      orderCount: 0,
      customers: new Set<string>(),
      deliveryCount: 0,
      pickupCount: 0,
      totalRevenue: 0,
      totalItemQty: 0,
    });
  }

  for (const order of orders || []) {
    if (!order || order.status === 'cancelled') continue;
    const lunarKey = order.deliveryDateLunar || 'Chưa rõ';
    let entry = bucket.get(lunarKey);
    if (!entry) {
      entry = {
        solar: order.deliveryDateSolar || '',
        orderCount: 0,
        customers: new Set<string>(),
        deliveryCount: 0,
        pickupCount: 0,
        totalRevenue: 0,
        totalItemQty: 0,
      };
      bucket.set(lunarKey, entry);
    }

    entry.orderCount += 1;
    const phoneDigits = normalizeVietnamesePhone(order.customerPhone || '').replace(/\D/g, '');
    const custIdentity =
      phoneDigits.length >= 8
        ? phoneDigits
        : removeVietnameseTones(String(order.customerName || order.id).trim()) || order.id;
    entry.customers.add(custIdentity);

    const isPickup =
      isPickupDeliveryMethod(order.deliveryMethod) ||
      String(order.customerAddress || '').toLowerCase().startsWith('tự qua lấy');
    if (isPickup) {
      entry.pickupCount += 1;
    } else {
      entry.deliveryCount += 1;
    }

    entry.totalRevenue += Math.round(Number(order.subtotal) || 0);
    const qtySum = (order.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0);
    entry.totalItemQty = Math.round((entry.totalItemQty + qtySum) * 10000) / 10000;
  }

  const rows: DailyCustomerSummaryRow[] = [];
  for (const [lunar, entry] of bucket.entries()) {
    const meta = dateMeta.get(lunar);
    rows.push({
      lunar,
      solar: meta?.solar || entry.solar,
      weekday: meta?.weekday || '',
      note: meta?.note,
      orderCount: entry.orderCount,
      uniqueCustomerCount: entry.customers.size,
      deliveryCount: entry.deliveryCount,
      pickupCount: entry.pickupCount,
      totalRevenue: entry.totalRevenue,
      totalItemQty: entry.totalItemQty,
    });
  }

  rows.sort((a, b) => {
    const ia = dateMeta.get(a.lunar)?.index ?? 999;
    const ib = dateMeta.get(b.lunar)?.index ?? 999;
    return ia - ib || a.lunar.localeCompare(b.lunar, 'vi');
  });

  return rows;
}

export interface KitchenSummaryRow {
  key: string;
  stt: number;
  name: string;
  variantLabel?: string;
  unit: string;
  totalQty: number;
  orderCount: number;
  byDate: Record<string, number>;
}

export function aggregateKitchenSummaryByDate(
  orders: TetPreorder[],
  filterLunarDate?: string
): KitchenSummaryRow[] {
  const map = new Map<string, KitchenSummaryRow>();

  for (const order of orders || []) {
    if (!order || order.status === 'cancelled') continue;
    if (filterLunarDate && filterLunarDate !== 'ALL' && order.deliveryDateLunar !== filterLunarDate) {
      continue;
    }

    const seenInOrder = new Set<string>();
    for (const item of order.items || []) {
      const key = item.variantId ? `${item.itemId}::${item.variantId}` : item.itemId;
      let existing = map.get(key);
      if (!existing) {
        existing = {
          key,
          stt: item.stt || 999,
          name: item.name,
          variantLabel: item.variantLabel,
          unit: item.unit,
          totalQty: 0,
          orderCount: 0,
          byDate: {},
        };
        map.set(key, existing);
      }
      const qty = Number(item.qty) || 0;
      existing.totalQty = Math.round((existing.totalQty + qty) * 10000) / 10000;
      const dateKey = order.deliveryDateLunar || 'Chưa rõ';
      existing.byDate[dateKey] = Math.round(((existing.byDate[dateKey] || 0) + qty) * 10000) / 10000;
      if (!seenInOrder.has(key)) {
        seenInOrder.add(key);
        existing.orderCount += 1;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.stt - b.stt || a.name.localeCompare(b.name, 'vi'));
}

export function convertTetPreorderToPosOrderPayload(
  preorder: TetPreorder,
  customerId: string,
  linkedCustomer?: Customer
): Omit<Order, 'id' | 'createdAt'> {
  const orderItems: OrderItem[] = (preorder.items || []).map(it => {
    const baseName = it.variantLabel ? `${it.name} (${it.variantLabel})` : it.name;
    const displayName = it.note ? `${baseName} [${it.note}]` : baseName;
    return {
      productId: it.variantId ? `${it.itemId}_${it.variantId}` : it.itemId,
      name: displayName,
      unit: it.unit,
      price: Number(it.unitPrice) || 0,
      originalPrice: Number(it.unitPrice) || 0,
      cost: 0,
      qty: Number(it.qty) || 1,
      image: '🧧',
    };
  });

  const total = Math.max(0, Math.round(Number(preorder.subtotal) || 0));
  const deposited = preorder.depositPaid
    ? Math.min(total, Math.max(0, Math.round(Number(preorder.depositAmount) || 0)))
    : 0;

  let paymentMethod: Order['paymentMethod'] = 'debt';
  let paidAmount = 0;
  let debtAmount = total;

  if (deposited >= total && total > 0) {
    paymentMethod = 'transfer';
    paidAmount = total;
    debtAmount = 0;
  } else if (deposited > 0) {
    paymentMethod = 'partial';
    paidAmount = deposited;
    debtAmount = Math.max(0, total - deposited);
  } else {
    // Unpaid / COD Tet preorders have not yet collected cash on push-to-POS
    paymentMethod = 'debt';
    paidAmount = 0;
    debtAmount = total;
  }

  const isPickup =
    isPickupDeliveryMethod(preorder.deliveryMethod) ||
    String(preorder.customerAddress || '').toLowerCase().startsWith('tự qua lấy');
  const pickupLabel = isPickupDeliveryMethod(preorder.deliveryMethod)
    ? getDeliveryMethodLabel(preorder.deliveryMethod)
    : preorder.customerAddress;

  const canonicalName = linkedCustomer?.name || preorder.customerName || 'Khách đặt Tết';
  const preNameClean = removeVietnameseTones(String(preorder.customerName || '').trim());
  const custNameClean = removeVietnameseTones(String(linkedCustomer?.name || '').trim());

  let canonicalPhone = preorder.customerPhone || '';
  let extraPhoneNote = '';
  if (linkedCustomer) {
    const matchesP1 = linkedCustomer.phone
      ? isPhoneMatching(linkedCustomer.phone, preorder.customerPhone || '')
      : false;
    const matchesP2 = linkedCustomer.phone2
      ? isPhoneMatching(linkedCustomer.phone2, preorder.customerPhone || '')
      : false;
    if (matchesP1 || matchesP2) {
      canonicalPhone = normalizeVietnamesePhone(preorder.customerPhone || '') || preorder.customerPhone;
    } else if (linkedCustomer.phone) {
      canonicalPhone = linkedCustomer.phone;
      if (preorder.customerPhone) {
        extraPhoneNote = `SĐT đặt Tết: ${preorder.customerPhone}`;
      }
    }
  }

  const canonicalAddress = isPickup
    ? linkedCustomer?.address || pickupLabel
    : preorder.customerAddress || linkedCustomer?.address || '';

  const scheduleTag = `[TET 2027 - ${preorder.id}] ${
    isPickup ? `${pickupLabel.toUpperCase()} • ` : ''
  }Giao ${preorder.deliveryDateLunar} (${preorder.deliveryDateSolar}) - ${preorder.deliveryTimeSlot}`;
  const aliasTag =
    linkedCustomer && preNameClean && custNameClean && preNameClean !== custNameClean
      ? `Tên đặt Tết: ${preorder.customerName}`
      : '';
  const noteParts = [scheduleTag, aliasTag, extraPhoneNote, preorder.note].filter(Boolean);

  return {
    customerId: linkedCustomer?.id || customerId || 'KH01',
    customerName: canonicalName,
    customerPhone: canonicalPhone,
    customerAddress: canonicalAddress,
    orderType: isPickup ? 'direct' : 'delivery',
    status: 'preparing',
    items: orderItems,
    subtotal: total,
    discountType: 'cash',
    discountValue: 0,
    discountAmount: 0,
    shippingFee: 0,
    shippingNote: noteParts.join(' | '),
    total,
    paymentMethod,
    cashGiven: 0,
    change: 0,
    paidAmount,
    debtAmount,
    updatedAt: new Date().toISOString(),
  };
}
