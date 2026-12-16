import type { Order, OrderItem } from '../types/index.ts';
import type {
  TetMenuItem,
  TetPreorder,
  TetPriceTier,
  TetStoreConfig,
} from '../types/tet.ts';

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
  config?: Pick<TetStoreConfig, 'bankCode' | 'bankAccount' | 'bankAccountName' | 'hotline'>
): string {
  const lines: string[] = [
    `ĐƠN ĐẶT ĐỒ TẾT 2027 - #${order.id}`,
    `Khách hàng: ${order.customerName}`,
    `SĐT: ${order.customerPhone}`,
    `Địa chỉ: ${order.customerAddress}`,
    `Ngày giao: ${order.deliveryDateLunar} (${order.deliveryDateSolar}) - ${order.deliveryTimeSlot}`,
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
      `- ${item.name}${variantSuffix} [${item.unit}]: ${item.qty} x ${formatMoneyPlain(item.unitPrice)} = ${formatMoneyPlain(item.lineTotal)}`
    );
    if (item.note) {
      lines.push(`  Ghi chú món: ${item.note}`);
    }
  }

  lines.push(`------------------------`);
  lines.push(`Tổng đơn: ${formatMoneyPlain(order.subtotal)}`);

  if (order.paymentPreference === 'full') {
    lines.push(`Thanh toán: Chuyển khoản 100% (${formatMoneyPlain(order.depositAmount)})`);
  } else if (order.paymentPreference === 'deposit' && order.depositAmount > 0) {
    lines.push(`Tiền cọc: ${formatMoneyPlain(order.depositAmount)}`);
    lines.push(`Còn lại khi nhận: ${formatMoneyPlain(Math.max(0, order.subtotal - order.depositAmount))}`);
  } else {
    lines.push(`Thanh toán: Thu hộ khi nhận hàng (COD)`);
  }

  if (order.note) {
    lines.push(`Ghi chú đơn: ${order.note}`);
  }

  if (config?.bankAccount && order.paymentPreference !== 'cod' && order.depositAmount > 0) {
    lines.push(
      `CK: ${config.bankCode || 'NH'} ${config.bankAccount} (${config.bankAccountName || ''})`
    );
  }

  return lines.join('\n');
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
  customerId: string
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

  const scheduleTag = `[TET 2027 - ${preorder.id}] Giao ${preorder.deliveryDateLunar} (${preorder.deliveryDateSolar}) - ${preorder.deliveryTimeSlot}`;
  const noteParts = [scheduleTag, preorder.note].filter(Boolean);

  return {
    customerId: customerId || 'KH01',
    customerName: preorder.customerName || 'Khách đặt Tết',
    customerPhone: preorder.customerPhone || '',
    customerAddress: preorder.customerAddress || '',
    orderType: 'delivery',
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
