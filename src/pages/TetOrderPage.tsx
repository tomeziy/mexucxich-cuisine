import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  ShoppingBag,
  Calendar,
  Clock,
  Phone,
  MapPin,
  User,
  CheckCircle2,
  Copy,
  Check,
  QrCode,
  Sparkles,
  X,
  MessageCircle,
  FileText,
  ChevronRight,
  RotateCcw,
} from 'lucide-react';
import type {
  TetMenuItem,
  TetMenuVariant,
  TetPreorder,
  TetPreorderItem,
  TetStoreConfig,
} from '../types/tet';
import { DEFAULT_TET_CONFIG, INITIAL_TET_MENU_2027, TET_CATEGORIES } from '../data/tetMenu2027';
import {
  fetchPublicTetStorefront,
  submitPublicTetPreorder,
} from '../services/tetSupabase';
import {
  buildTetVietQrUrl,
  calculateTetDeposit,
  copyTextReliable,
  formatTetBillForMessenger,
  generateTetOrderCode,
  getEffectiveTetItemPrice,
} from '../utils/tetOrder';
import { formatVND } from '../utils/format';
import { removeVietnameseTones } from '../utils/vietnamese';

const CUSTOMER_PROFILE_KEY = 'mxc_tet_customer_profile_v1';
const MY_ORDERS_KEY = 'mxc_tet_my_orders_v1';
const DRAFT_CART_KEY = 'mxc_tet_cart_v1';

interface SavedTetOrder extends TetPreorder {
  _savedToCloud?: boolean;
}

interface CartLine {
  key: string;
  itemId: string;
  stt: number;
  name: string;
  variantId?: string;
  variantLabel?: string;
  unit: string;
  qty: number;
  unitPrice: number;
  imageUrl?: string;
  emoji?: string;
  note?: string;
}

export const TetOrderPage: React.FC = () => {
  const [config, setConfig] = useState<TetStoreConfig>(DEFAULT_TET_CONFIG);
  const [menuItems, setMenuItems] = useState<TetMenuItem[]>(INITIAL_TET_MENU_2027);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const [cart, setCart] = useState<CartLine[]>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_CART_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Detail modal state
  const [activeDish, setActiveDish] = useState<TetMenuItem | null>(null);
  const [modalVariantId, setModalVariantId] = useState<string | undefined>(undefined);
  const [modalQty, setModalQty] = useState<number>(1);
  const [modalNote, setModalNote] = useState<string>('');

  // Checkout fields
  const [customerName, setCustomerName] = useState<string>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CUSTOMER_PROFILE_KEY) || '{}');
      return saved.customerName || '';
    } catch {
      return '';
    }
  });
  const [customerPhone, setCustomerPhone] = useState<string>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CUSTOMER_PROFILE_KEY) || '{}');
      return saved.customerPhone || '';
    } catch {
      return '';
    }
  });
  const [customerAddress, setCustomerAddress] = useState<string>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CUSTOMER_PROFILE_KEY) || '{}');
      return saved.customerAddress || '';
    } catch {
      return '';
    }
  });
  const [orderNote, setOrderNote] = useState<string>('');
  const [selectedLunarDate, setSelectedLunarDate] = useState<string>('23 âm');
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string>(
    DEFAULT_TET_CONFIG.timeSlots[0] || 'Sáng (8h - 11h30)'
  );
  const [paymentPreference, setPaymentPreference] = useState<'deposit' | 'full' | 'cod'>('deposit');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const [confirmedOrder, setConfirmedOrder] = useState<SavedTetOrder | null>(null);
  const [confirmedSavedToCloud, setConfirmedSavedToCloud] = useState<boolean>(true);
  const [copiedField, setCopiedField] = useState<string>('');
  const [showPlainBillText, setShowPlainBillText] = useState<boolean>(false);
  const [logoLoadError, setLogoLoadError] = useState<boolean>(false);

  const resolvedLogoUrl = useMemo(() => {
    const custom = (config.logoUrl || '').trim();
    if (custom) return custom;
    const base = (import.meta as any).env?.BASE_URL || '/';
    return `${base.endsWith('/') ? base : `${base}/`}tet-logo.png`;
  }, [config.logoUrl]);

  useEffect(() => {
    setLogoLoadError(false);
  }, [resolvedLogoUrl]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevTitle = document.title;
    document.title = `${config.campaignTitle || 'Đặt Đồ Tết 2027'} | Mexucxich Cuisine`;
    return () => {
      document.title = prevTitle;
    };
  }, [config.campaignTitle]);

  // Saved past bills on customer's phone
  const [myOrders, setMyOrders] = useState<SavedTetOrder[]>(() => {
    try {
      const raw = localStorage.getItem(MY_ORDERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [showHistoryModal, setShowHistoryModal] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    fetchPublicTetStorefront()
      .then(({ config: remoteCfg, items: remoteItems }) => {
        if (!mounted) return;
        setConfig(remoteCfg);
        setMenuItems(remoteItems);
        const firstEnabled = remoteCfg.deliveryDates.find(d => d.enabled);
        if (firstEnabled && !remoteCfg.deliveryDates.some(d => d.lunar === selectedLunarDate && d.enabled)) {
          setSelectedLunarDate(firstEnabled.lunar);
        }
        if (remoteCfg.timeSlots.length > 0 && !remoteCfg.timeSlots.includes(selectedTimeSlot)) {
          setSelectedTimeSlot(remoteCfg.timeSlots[0]);
        }
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_CART_KEY, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(
        CUSTOMER_PROFILE_KEY,
        JSON.stringify({ customerName, customerPhone, customerAddress })
      );
    } catch {
      // ignore
    }
  }, [customerName, customerPhone, customerAddress]);

  const activeTier = config.activePriceTier || 'preorder';

  // Re-sync prices if price tier changed cleanly while maintaining cart items
  const cartWithLivePrices = useMemo(() => {
    const itemMap = new Map(menuItems.map(m => [m.id, m]));
    return cart.map(line => {
      const dish = itemMap.get(line.itemId);
      const unitPrice = dish ? getEffectiveTetItemPrice(dish, activeTier, line.variantId) : line.unitPrice;
      return { ...line, unitPrice };
    });
  }, [cart, menuItems, activeTier]);

  const subtotal = useMemo(
    () => cartWithLivePrices.reduce((sum, l) => sum + Math.round(l.unitPrice * l.qty), 0),
    [cartWithLivePrices]
  );

  const totalItemsCount = useMemo(
    () =>
      Math.round(cartWithLivePrices.reduce((sum, l) => sum + l.qty, 0) * 100) / 100,
    [cartWithLivePrices]
  );

  useEffect(() => {
    if (config.depositPercent <= 0 && paymentPreference === 'deposit') {
      setPaymentPreference('cod');
    }
  }, [config.depositPercent, paymentPreference]);

  const depositAmount = useMemo(
    () => calculateTetDeposit(subtotal, config.depositPercent, paymentPreference),
    [subtotal, config.depositPercent, paymentPreference]
  );

  const categoriesAvailable = useMemo(() => {
    const set = new Set(menuItems.filter(m => m.isActive).map(m => m.category));
    const ordered: string[] = [];
    for (const c of TET_CATEGORIES) {
      if (set.has(c)) ordered.push(c);
    }
    for (const c of set) {
      if (!ordered.includes(c)) ordered.push(c);
    }
    return ordered;
  }, [menuItems]);

  const filteredDishes = useMemo(() => {
    const q = removeVietnameseTones(searchQuery.trim().toLowerCase());
    return menuItems
      .filter(item => item.isActive)
      .filter(item => {
        if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
        if (!q) return true;
        const haystack = removeVietnameseTones(
          `${item.stt} ${item.name} ${item.description} ${item.unit} ${item.category}`.toLowerCase()
        );
        return haystack.includes(q);
      })
      .sort((a, b) => a.stt - b.stt);
  }, [menuItems, selectedCategory, searchQuery]);

  const groupedDishes = useMemo(() => {
    const groups: Array<{ category: string; items: TetMenuItem[] }> = [];
    const byCat = new Map<string, TetMenuItem[]>();
    for (const item of filteredDishes) {
      const list = byCat.get(item.category) || [];
      list.push(item);
      byCat.set(item.category, list);
    }
    for (const cat of categoriesAvailable) {
      const items = byCat.get(cat);
      if (items && items.length > 0) {
        groups.push({ category: cat, items });
      }
    }
    return groups;
  }, [filteredDishes, categoriesAvailable]);

  const openDishModal = (dish: TetMenuItem) => {
    setActiveDish(dish);
    const defaultVariant = dish.variants && dish.variants.length > 0 ? dish.variants[0].id : undefined;
    setModalVariantId(defaultVariant);
    const key = defaultVariant ? `${dish.id}::${defaultVariant}` : dish.id;
    const existing = cart.find(c => c.key === key);
    setModalQty(existing ? existing.qty : 1);
    setModalNote(existing?.note || '');
  };

  const addOrUpdateCartLine = (
    dish: TetMenuItem,
    qtyDelta: number,
    variant?: TetMenuVariant,
    exactQty?: number,
    note?: string
  ) => {
    if (dish.isSoldOut) return;
    const key = variant ? `${dish.id}::${variant.id}` : dish.id;
    const unitPrice = getEffectiveTetItemPrice(dish, activeTier, variant?.id);

    setCart(prev => {
      const existingIdx = prev.findIndex(l => l.key === key);
      if (existingIdx >= 0) {
        const current = prev[existingIdx];
        const nextQty =
          exactQty !== undefined
            ? Math.round(exactQty * 100) / 100
            : Math.round((current.qty + qtyDelta) * 100) / 100;
        if (nextQty <= 0) {
          return prev.filter(l => l.key !== key);
        }
        return prev.map((l, idx) =>
          idx === existingIdx
            ? {
                ...l,
                qty: nextQty,
                unitPrice,
                note: note !== undefined ? note : l.note,
              }
            : l
        );
      }

      const initQty = exactQty !== undefined ? exactQty : qtyDelta;
      if (initQty <= 0) return prev;
      return [
        ...prev,
        {
          key,
          itemId: dish.id,
          stt: dish.stt,
          name: dish.name,
          variantId: variant?.id,
          variantLabel: variant?.label,
          unit: dish.unit,
          qty: Math.round(initQty * 100) / 100,
          unitPrice,
          imageUrl: dish.imageUrl,
          emoji: dish.emoji,
          note: note || '',
        },
      ];
    });
  };

  const getDishTotalCartQty = (dishId: string): number => {
    return Math.round(
      cartWithLivePrices
        .filter(l => l.itemId === dishId)
        .reduce((s, l) => s + l.qty, 0) * 100
    ) / 100;
  };

  const handleCopyText = async (text: string, fieldId: string) => {
    const ok = await copyTextReliable(text);
    if (ok) {
      setCopiedField(fieldId);
      setTimeout(() => setCopiedField(prev => (prev === fieldId ? '' : prev)), 2500);
    } else if (fieldId === 'bill') {
      setShowPlainBillText(true);
    } else {
      alert('Trình duyệt chặn tự động copy — bạn vui lòng chạm giữ trực tiếp vào chữ để copy.');
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (!config.isOpen) {
      setSubmitError(`Quán hiện đang tạm ngừng nhận đơn mới. Vui lòng gọi ${config.hotline} nhé!`);
      return;
    }

    if (cartWithLivePrices.length === 0) {
      setSubmitError('Vui lòng chọn ít nhất 1 món vào bill trước khi đặt hàng!');
      return;
    }

    // Block sold-out or deactivated cached cart items
    const itemMap = new Map(menuItems.map(m => [m.id, m]));
    const unavailableItem = cartWithLivePrices.find(line => {
      const m = itemMap.get(line.itemId);
      return !m || !m.isActive || m.isSoldOut;
    });
    if (unavailableItem) {
      setSubmitError(
        `Món "${unavailableItem.name}" hiện đã hết hàng hoặc ngừng bán. Vui lòng xóa món này khỏi bill trước khi đặt!`
      );
      return;
    }

    if (!customerName.trim()) {
      setSubmitError('Vui lòng nhập Tên hoặc Facebook của bạn để quán tiện liên hệ!');
      return;
    }
    const cleanPhone = customerPhone.replace(/\D/g, '');
    if (cleanPhone.length < 9) {
      setSubmitError('Vui lòng nhập Số điện thoại hợp lệ (ít nhất 9 số)!');
      return;
    }
    if (!customerAddress.trim()) {
      setSubmitError('Vui lòng nhập Địa chỉ nhận hàng chi tiết!');
      return;
    }

    const chosenDateObj =
      config.deliveryDates.find(d => d.lunar === selectedLunarDate) ||
      config.deliveryDates.find(d => d.enabled) ||
      config.deliveryDates[0];

    const preorderItems: TetPreorderItem[] = cartWithLivePrices.map(line => ({
      itemId: line.itemId,
      stt: line.stt,
      name: line.name,
      variantId: line.variantId,
      variantLabel: line.variantLabel,
      unit: line.unit,
      qty: line.qty,
      unitPrice: line.unitPrice,
      lineTotal: Math.round(line.unitPrice * line.qty),
      note: line.note || undefined,
    }));

    const effectivePreference =
      config.depositPercent <= 0 && paymentPreference === 'deposit' ? 'cod' : paymentPreference;
    const effectiveDeposit = calculateTetDeposit(subtotal, config.depositPercent, effectivePreference);

    const order: TetPreorder = {
      id: generateTetOrderCode(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerAddress: customerAddress.trim(),
      deliveryDateLunar: chosenDateObj?.lunar || selectedLunarDate,
      deliveryDateSolar: chosenDateObj?.solar || '',
      deliveryTimeSlot: selectedTimeSlot,
      items: preorderItems,
      priceTier: activeTier,
      subtotal,
      depositAmount: effectiveDeposit,
      depositPaid: false,
      paymentPreference: effectivePreference,
      note: orderNote.trim(),
      status: 'new',
    };

    setIsSubmitting(true);
    const res = await submitPublicTetPreorder(order);
    setIsSubmitting(false);

    const finalOrder: SavedTetOrder = {
      ...order,
      id: res.orderId || order.id,
      _savedToCloud: res.savedToCloud,
    };

    if (!res.savedToCloud && res.error !== 'TABLES_MISSING') {
      // Transient network error: preserve cart so customer doesn't lose selections if they retry
      setSubmitError(
        `Chưa gửi được đơn lên Cloud (${res.error || 'mạng yếu'}). Hãy kiểm tra mạng và bấm lại, hoặc copy bill gửi trực tiếp cho Hằng.`
      );
      return;
    }

    setConfirmedOrder(finalOrder);
    setConfirmedSavedToCloud(res.savedToCloud);
    setShowPlainBillText(!res.savedToCloud);
    setCart([]);
    localStorage.removeItem(DRAFT_CART_KEY);

    setMyOrders(prev => {
      const next = [finalOrder, ...prev.filter(o => o.id !== finalOrder.id)].slice(0, 15);
      try {
        localStorage.setItem(MY_ORDERS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToCheckout = () => {
    const el = document.getElementById('tet-bill-checkout');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // =========================================================================
  // CONFIRMED ORDER BILL + VIETQR VIEW
  // =========================================================================
  if (confirmedOrder) {
    const messengerText = formatTetBillForMessenger(confirmedOrder, config);
    const qrAmount = confirmedOrder.depositAmount;
    const qrUrl =
      confirmedOrder.paymentPreference !== 'cod' && qrAmount > 0
        ? buildTetVietQrUrl(config, qrAmount, confirmedOrder.id, confirmedOrder.customerName)
        : '';

    return (
      <div className="min-h-screen bg-gradient-to-b from-red-50 via-amber-50/40 to-stone-50 pb-12">
        <div className="bg-gradient-to-r from-red-800 via-red-700 to-amber-700 text-white px-4 py-4 shadow-md">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl">🧧</span>
              <div>
                <h1 className="font-extrabold text-base sm:text-lg leading-tight">
                  {config.campaignTitle}
                </h1>
                <p className="text-xs text-amber-100">Xác nhận đơn đặt đồ Tết 2027</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfirmedOrder(null)}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold transition"
            >
              Về Menu
            </button>
          </div>
        </div>

        <div className="max-w-2xl mx-auto px-3 sm:px-4 pt-5 space-y-4">
          <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm p-4 sm:p-5 text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              Đã tạo Bill đặt Tết #{confirmedOrder.id}!
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              {confirmedSavedToCloud
                ? 'Đơn của bạn đã được gửi thẳng về hệ thống bếp Mexucxich Cuisine.'
                : 'Bill đã được tạo xong! Hãy bấm nút "Copy Bill gửi Messenger" bên dưới để gửi cho Hằng xác nhận ngay nhé.'}
            </p>
          </div>

          {/* Styled Printable / Screenshot Bill Card */}
          <div className="bg-white rounded-2xl border-2 border-amber-300 shadow-md overflow-hidden">
            <div className="bg-amber-50 px-4 py-3 border-b border-dashed border-amber-300 flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase font-bold text-amber-800 tracking-wider">
                  BILL ĐẶT ĐỒ TẾT 2027
                </p>
                <p className="text-base font-black text-slate-900">#{confirmedOrder.id}</p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-bold">
                Giao {confirmedOrder.deliveryDateLunar} ({confirmedOrder.deliveryDateSolar})
              </span>
            </div>

            <div className="p-4 space-y-3 text-xs sm:text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-100">
                <div>
                  <p className="text-slate-500 text-[11px]">Khách hàng</p>
                  <p className="font-bold text-slate-900">{confirmedOrder.customerName}</p>
                </div>
                <div>
                  <p className="text-slate-500 text-[11px]">Số điện thoại</p>
                  <p className="font-bold text-slate-900">{confirmedOrder.customerPhone}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-slate-500 text-[11px]">Địa chỉ nhận hàng</p>
                  <p className="font-semibold text-slate-800">{confirmedOrder.customerAddress}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-slate-500 text-[11px]">Khung giờ giao dự kiến</p>
                  <p className="font-bold text-red-700">
                    {confirmedOrder.deliveryDateLunar} ({confirmedOrder.deliveryDateSolar}) • {confirmedOrder.deliveryTimeSlot}
                  </p>
                </div>
                {confirmedOrder.note && (
                  <div className="sm:col-span-2">
                    <p className="text-slate-500 text-[11px]">Ghi chú đơn</p>
                    <p className="italic text-slate-700">{confirmedOrder.note}</p>
                  </div>
                )}
              </div>

              <div className="divide-y divide-dashed divide-slate-200">
                {confirmedOrder.items.map((it, idx) => (
                  <div key={`${it.itemId}_${it.variantId || idx}`} className="py-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">
                        {it.name}
                        {it.variantLabel && (
                          <span className="ml-1.5 text-[11px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                            {it.variantLabel}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {it.qty} × {formatVND(it.unitPrice)} ({it.unit})
                      </p>
                      {it.note && <p className="text-xs text-amber-700 italic">Ghi chú: {it.note}</p>}
                    </div>
                    <p className="font-extrabold text-slate-900 shrink-0">
                      {formatVND(it.lineTotal)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t-2 border-slate-200 space-y-1.5">
                <div className="flex justify-between items-center text-sm">
                  <span className="font-semibold text-slate-600">Tổng tiền hàng:</span>
                  <span className="font-black text-lg text-slate-900">{formatVND(confirmedOrder.subtotal)}</span>
                </div>
                {confirmedOrder.paymentPreference !== 'cod' ? (
                  <>
                    <div className="flex justify-between items-center text-sm">
                      <span className="font-bold text-red-700">
                        {confirmedOrder.paymentPreference === 'full'
                          ? 'Thanh toán chuyển khoản (100%):'
                          : `Tiền cọc giữ đơn (${config.depositPercent}%):`}
                      </span>
                      <span className="font-black text-base text-red-700">
                        {formatVND(confirmedOrder.depositAmount)}
                      </span>
                    </div>
                    {confirmedOrder.subtotal > confirmedOrder.depositAmount && (
                      <div className="flex justify-between items-center text-xs text-slate-500">
                        <span>Còn lại thanh toán khi nhận hàng:</span>
                        <span className="font-bold text-slate-700">
                          {formatVND(confirmedOrder.subtotal - confirmedOrder.depositAmount)}
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex justify-between items-center text-xs text-slate-600">
                    <span>Hình thức:</span>
                    <span className="font-bold text-slate-800">Thanh toán khi nhận hàng (COD)</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* VietQR Payment Block */}
          {qrUrl && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-slate-900">
                <QrCode className="w-5 h-5 text-red-600" />
                <h3 className="font-extrabold text-sm sm:text-base">
                  Quét mã VietQR để chuyển khoản giữ đơn
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 flex justify-center">
                  <img
                    src={qrUrl}
                    alt="Mã VietQR chuyển khoản"
                    className="w-52 h-auto rounded-lg shadow-xs bg-white"
                  />
                </div>
                <div className="space-y-2 text-xs">
                  <div className="bg-amber-50/70 p-2.5 rounded-xl border border-amber-200">
                    <p className="text-slate-500">Ngân hàng & Chủ TK</p>
                    <p className="font-extrabold text-slate-900 text-sm">
                      {config.bankCode} • {config.bankAccountName}
                    </p>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-slate-500">Số tài khoản</p>
                      <p className="font-mono font-black text-sm text-slate-900">{config.bankAccount}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyText(config.bankAccount, 'stk')}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold flex items-center gap-1"
                    >
                      {copiedField === 'stk' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedField === 'stk' ? 'Đã copy' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-slate-500">Nội dung chuyển khoản</p>
                      <p className="font-mono font-bold text-slate-900 truncate">
                        {confirmedOrder.id} {confirmedOrder.customerName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyText(`${confirmedOrder.id} ${confirmedOrder.customerName}`, 'memo')}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white font-bold flex items-center gap-1 shrink-0"
                    >
                      {copiedField === 'memo' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedField === 'memo' ? 'Đã copy' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons: Copy Messenger + Open Facebook + Plain Bill Textarea + New Order */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleCopyText(messengerText, 'bill')}
                className="py-3.5 px-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-extrabold text-sm shadow-md flex items-center justify-center gap-2 transition active:scale-95"
              >
                {copiedField === 'bill' ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Đã copy Bill! Dán vào Messenger ngay</span>
                  </>
                ) : (
                  <>
                    <MessageCircle className="w-4 h-4" />
                    <span>Copy Bill gửi Messenger cho Hằng</span>
                  </>
                )}
              </button>

              {config.facebookUrl ? (
                <a
                  href={config.facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-3.5 px-4 rounded-2xl bg-sky-50 border-2 border-sky-300 hover:bg-sky-100 text-sky-900 font-extrabold text-sm flex items-center justify-center gap-2 transition active:scale-95"
                >
                  <MessageCircle className="w-4 h-4 text-sky-600" />
                  <span>Mở Facebook nhắn Hằng</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmedOrder(null);
                    setOrderNote('');
                  }}
                  className="py-3.5 px-4 rounded-2xl bg-white border-2 border-amber-400 hover:bg-amber-50 text-amber-900 font-extrabold text-sm flex items-center justify-center gap-2 transition active:scale-95"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Đặt thêm đơn mới</span>
                </button>
              )}
            </div>

            {config.facebookUrl && (
              <button
                type="button"
                onClick={() => {
                  setConfirmedOrder(null);
                  setOrderNote('');
                }}
                className="w-full py-3 px-4 rounded-2xl bg-white border-2 border-amber-400 hover:bg-amber-50 text-amber-900 font-extrabold text-sm flex items-center justify-center gap-2 transition active:scale-95"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Đặt thêm đơn mới</span>
              </button>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-600">Nội dung Bill dạng văn bản (nhấn giữ để copy nếu cần):</span>
                <button
                  type="button"
                  onClick={() => setShowPlainBillText(v => !v)}
                  className="font-extrabold text-blue-700 underline"
                >
                  {showPlainBillText ? 'Thu gọn' : 'Hiện chữ'}
                </button>
              </div>
              {showPlainBillText && (
                <textarea
                  readOnly
                  rows={8}
                  value={messengerText}
                  onFocus={e => e.currentTarget.select()}
                  className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-800 resize-none"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MAIN STOREFRONT + LIVE BILL
  // =========================================================================
  const activeModalVariant =
    activeDish?.variants?.find(v => v.id === modalVariantId) || activeDish?.variants?.[0];
  const modalUnitPrice = activeDish
    ? getEffectiveTetItemPrice(activeDish, activeTier, activeModalVariant?.id)
    : 0;

  return (
    <div className="min-h-screen bg-gradient-to-b from-red-50/70 via-amber-50/30 to-stone-50 pb-28 lg:pb-12">
      {/* Hero Banner */}
      <header className="bg-gradient-to-r from-red-800 via-red-700 to-amber-700 text-white shadow-lg">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 py-4 sm:py-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border-2 border-amber-300/90 bg-red-950/60 overflow-hidden shadow-md shrink-0 flex items-center justify-center">
                {!logoLoadError ? (
                  <img
                    src={resolvedLogoUrl}
                    alt="Logo Tết Mexucxich Cuisine"
                    onError={() => setLogoLoadError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-3xl">🧧</span>
                )}
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-red-950 text-[11px] font-black uppercase tracking-wider shadow-xs">
                    <Sparkles className="w-3 h-3" /> Tết Đinh Mùi 2027
                  </span>
                  <span className="text-xs font-bold bg-white/15 px-2.5 py-0.5 rounded-full">
                    {activeTier === 'preorder' ? 'Đang áp dụng: Giá đặt trước ưu đãi' : 'Đang áp dụng: Giá Tết'}
                  </span>
                </div>
                <h1 className="text-lg sm:text-2xl font-black tracking-tight leading-snug">
                  {config.campaignTitle}
                </h1>
                <p className="text-xs sm:text-sm text-amber-100 font-medium">
                  {config.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={`tel:${config.hotline}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white text-red-800 font-extrabold text-xs shadow-sm hover:bg-amber-50 transition"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Hotline: {config.hotline}</span>
              </a>
              {myOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHistoryModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-950/40 hover:bg-red-950/60 border border-white/25 text-white font-bold text-xs transition"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Đơn đã đặt ({myOrders.length})</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {!config.isOpen && (
        <div className="max-w-7xl mx-auto px-3 sm:px-5 pt-4">
          <div className="bg-amber-100 border-2 border-amber-400 text-amber-950 rounded-2xl p-3.5 text-sm font-bold text-center">
            Quán hiện đang tạm ngừng nhận đơn online mới trên web. Vui lòng gọi {config.hotline} hoặc nhắn tin trực tiếp cho Hằng nhé!
          </div>
        </div>
      )}

      {/* Main Split Layout: Menu (Left) + Live Bill & Checkout (Right on Desktop / Scroll Target on Mobile) */}
      <div className="max-w-7xl mx-auto px-3 sm:px-5 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Menu Column */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          {/* Sticky Search & Category Pills */}
          <div className="sticky top-0 z-20 bg-stone-50/95 backdrop-blur-md pt-2 pb-2.5 -mx-1 px-1 space-y-2 border-b border-amber-200/70">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Tìm nhanh món Tết (VD: bánh chưng, gà ủ muối, chả cốm, lạp xường...)"
                className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-white border border-amber-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500 shadow-2xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition shrink-0 ${
                  selectedCategory === 'ALL'
                    ? 'bg-red-700 text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:border-amber-300'
                }`}
              >
                Tất cả ({menuItems.filter(m => m.isActive).length} món)
              </button>
              {categoriesAvailable.map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition shrink-0 ${
                    selectedCategory === cat
                      ? 'bg-red-700 text-white shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:border-amber-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {isLoading ? (
            <div className="bg-white rounded-2xl p-8 text-center text-slate-500 font-semibold border border-slate-200">
              Đang tải Menu Tết 79 món...
            </div>
          ) : groupedDishes.length === 0 ? (
            <div className="bg-white rounded-2xl p-8 text-center text-slate-500 font-semibold border border-slate-200">
              Không tìm thấy món phù hợp với "{searchQuery}".
            </div>
          ) : (
            <div className="space-y-6">
              {groupedDishes.map(group => (
                <section key={group.category} className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-sm sm:text-base font-black text-red-900 uppercase tracking-wide flex items-center gap-2">
                      <span className="w-1.5 h-5 rounded-full bg-red-600 inline-block" />
                      <span>{group.category}</span>
                    </h2>
                    <span className="text-xs font-bold text-slate-500">{group.items.length} món</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {group.items.map(dish => {
                      const effectivePrice = getEffectiveTetItemPrice(dish, activeTier);
                      const hasVariants = Boolean(dish.variants && dish.variants.length > 0);
                      const qtyInCart = getDishTotalCartQty(dish.id);
                      const savings =
                        activeTier === 'preorder' && dish.tetPrice > dish.preorderPrice
                          ? dish.tetPrice - dish.preorderPrice
                          : 0;

                      return (
                        <div
                          key={dish.id}
                          className={`bg-white rounded-2xl border transition overflow-hidden flex gap-3 p-3 ${
                            qtyInCart > 0
                              ? 'border-red-400 ring-1 ring-red-200 shadow-sm'
                              : 'border-slate-200/90 hover:border-amber-300 shadow-2xs'
                          } ${dish.isSoldOut ? 'opacity-60' : ''}`}
                        >
                          {/* Image / Emoji Thumbnail */}
                          <button
                            type="button"
                            onClick={() => openDishModal(dish)}
                            className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-gradient-to-br from-amber-50 to-red-50 border border-amber-200/70 shrink-0 overflow-hidden flex items-center justify-center relative group"
                            title="Bấm để xem ảnh, mô tả & chọn chi tiết"
                          >
                            {dish.imageUrl ? (
                              <img
                                src={dish.imageUrl}
                                alt={dish.name}
                                className="w-full h-full object-cover group-hover:scale-105 transition"
                                loading="lazy"
                              />
                            ) : (
                              <span className="text-3xl sm:text-4xl">{dish.emoji || '🧧'}</span>
                            )}
                            <span className="absolute top-1 left-1 bg-slate-900/75 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md">
                              #{dish.stt}
                            </span>
                          </button>

                          {/* Dish Details & Quick Controls */}
                          <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                            <div>
                              <button
                                type="button"
                                onClick={() => openDishModal(dish)}
                                className="text-left font-extrabold text-sm text-slate-900 hover:text-red-700 leading-snug line-clamp-2 transition"
                              >
                                {dish.name}
                              </button>
                              <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                <span className="text-[11px] font-bold text-amber-800 bg-amber-100/80 px-1.5 py-0.5 rounded">
                                  {dish.unit}
                                </span>
                                {hasVariants && (
                                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                    {dish.variants!.length} tùy chọn
                                  </span>
                                )}
                                {dish.isSoldOut && (
                                  <span className="text-[10px] font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded">
                                    Hết hàng
                                  </span>
                                )}
                              </div>
                              {dish.description && (
                                <p
                                  onClick={() => openDishModal(dish)}
                                  className="text-[11px] text-slate-500 line-clamp-2 mt-1 cursor-pointer"
                                >
                                  {dish.description}
                                </p>
                              )}
                            </div>

                            <div className="flex items-end justify-between gap-2 pt-1">
                              <div>
                                <p className="font-black text-red-700 text-sm sm:text-base leading-none">
                                  {hasVariants ? 'Từ ' : ''}
                                  {formatVND(effectivePrice)}
                                </p>
                                {savings > 0 && (
                                  <p className="text-[10px] text-slate-400 line-through mt-0.5">
                                    Giá Tết: {formatVND(dish.tetPrice)}
                                  </p>
                                )}
                              </div>

                              {!dish.isSoldOut && config.isOpen && (
                                hasVariants ? (
                                  <button
                                    type="button"
                                    onClick={() => openDishModal(dish)}
                                    className="px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold transition active:scale-95 shrink-0 flex items-center gap-1"
                                  >
                                    {qtyInCart > 0 ? (
                                      <span>Đã chọn ({qtyInCart})</span>
                                    ) : (
                                      <>
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>Chọn loại</span>
                                      </>
                                    )}
                                  </button>
                                ) : qtyInCart > 0 ? (
                                  <div className="flex items-center gap-1 bg-red-50 border border-red-200 rounded-xl p-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => addOrUpdateCartLine(dish, -1)}
                                      className="w-7 h-7 rounded-lg bg-white hover:bg-red-100 text-red-700 flex items-center justify-center font-bold shadow-2xs"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openDishModal(dish)}
                                      className="min-w-[26px] text-center font-black text-xs text-red-900"
                                      title="Bấm để sửa số lượng hoặc ghi chú"
                                    >
                                      {qtyInCart}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => addOrUpdateCartLine(dish, 1)}
                                      className="w-7 h-7 rounded-lg bg-red-600 hover:bg-red-700 text-white flex items-center justify-center font-bold shadow-2xs"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => addOrUpdateCartLine(dish, 1)}
                                    className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-red-600 hover:text-white text-amber-950 text-xs font-extrabold transition active:scale-95 shrink-0 flex items-center gap-1"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Chọn</span>
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Live Bill & Checkout Form */}
        <aside id="tet-bill-checkout" className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-4 space-y-4">
          <form
            onSubmit={handleSubmitOrder}
            className="bg-white rounded-2xl border-2 border-amber-300 shadow-lg overflow-hidden"
          >
            <div className="bg-gradient-to-r from-red-700 to-amber-600 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5" />
                <div>
                  <h2 className="font-black text-sm sm:text-base leading-tight">
                    BILL ĐẶT ĐỒ TẾT CỦA BẠN
                  </h2>
                  <p className="text-[11px] text-amber-100">
                    Chọn món xong là tự thành bill chi tiết
                  </p>
                </div>
              </div>
              {cartWithLivePrices.length > 0 && (
                <span className="bg-white text-red-700 font-black text-xs px-2.5 py-1 rounded-full">
                  {totalItemsCount} phần
                </span>
              )}
            </div>

            <div className="p-4 space-y-4">
              {/* Cart Items List */}
              {cartWithLivePrices.length === 0 ? (
                <div className="py-6 text-center bg-amber-50/50 rounded-xl border border-dashed border-amber-300 space-y-1">
                  <p className="text-2xl">🧺</p>
                  <p className="text-xs font-bold text-slate-600">
                    Chưa có món nào trong bill
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Bấm "+ Chọn" bên danh sách món để lên bill ngay
                  </p>
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 pr-1">
                  {cartWithLivePrices.map(line => (
                    <div key={line.key} className="py-2 flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-slate-900 leading-snug">
                          {line.name}
                          {line.variantLabel && (
                            <span className="ml-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                              {line.variantLabel}
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatVND(line.unitPrice)} / {line.unit}
                        </p>
                        {line.note && (
                          <p className="text-[10px] text-red-700 italic">Ghi chú: {line.note}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="flex items-center gap-0.5 bg-slate-100 rounded-lg p-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCart(prev =>
                                prev
                                  .map(c =>
                                    c.key === line.key
                                      ? {
                                          ...c,
                                          qty:
                                            Math.round(
                                              (c.qty - (c.qty % 1 !== 0 ? 0.5 : 1)) * 100
                                            ) / 100,
                                        }
                                      : c
                                  )
                                  .filter(c => c.qty > 0)
                              )
                            }
                            className="w-6 h-6 rounded bg-white text-slate-700 flex items-center justify-center font-bold"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="min-w-[24px] text-center font-extrabold text-slate-900">
                            {line.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart(prev =>
                                prev.map(c =>
                                  c.key === line.key
                                    ? { ...c, qty: Math.round((c.qty + 1) * 100) / 100 }
                                    : c
                                )
                              )
                            }
                            className="w-6 h-6 rounded bg-white text-slate-700 flex items-center justify-center font-bold"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="text-right min-w-[68px]">
                          <p className="font-black text-slate-900">
                            {formatVND(Math.round(line.unitPrice * line.qty))}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCart(prev => prev.filter(c => c.key !== line.key))}
                          className="text-slate-400 hover:text-rose-600 p-1"
                          title="Xóa món này"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Totals Summary */}
              <div className="bg-amber-50/80 rounded-xl p-3 border border-amber-200 flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-amber-900">
                  Tổng tiền tạm tính
                </span>
                <span className="text-xl font-black text-red-700">
                  {formatVND(subtotal)}
                </span>
              </div>

              {/* Delivery Date Picker (15 am - 27 am) */}
              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-red-600" />
                  <span>Chọn Ngày nhận hàng (15 âm – 27 âm Tết 2027)</span>
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                  {config.deliveryDates
                    .filter(d => d.enabled)
                    .map(d => {
                      const active = selectedLunarDate === d.lunar;
                      return (
                        <button
                          key={d.lunar}
                          type="button"
                          onClick={() => setSelectedLunarDate(d.lunar)}
                          className={`p-1.5 rounded-xl border text-left transition ${
                            active
                              ? 'bg-red-700 border-red-700 text-white shadow-xs'
                              : 'bg-white border-slate-200 hover:border-amber-400 text-slate-800'
                          }`}
                        >
                          <div className="font-black text-xs leading-tight">{d.lunar}</div>
                          <div
                            className={`text-[10px] leading-tight ${
                              active ? 'text-amber-100' : 'text-slate-500'
                            }`}
                          >
                            {d.solar.slice(0, 5)} ({d.weekday})
                          </div>
                          {d.note && (
                            <div
                              className={`text-[9px] font-bold truncate mt-0.5 ${
                                active ? 'text-amber-200' : 'text-red-600'
                              }`}
                            >
                              {d.note}
                            </div>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Time Slot Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-red-600" />
                  <span>Khung giờ giao dự kiến</span>
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {config.timeSlots.map(slot => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setSelectedTimeSlot(slot)}
                      className={`px-2.5 py-2 rounded-xl border text-xs font-bold transition text-center ${
                        selectedTimeSlot === slot
                          ? 'bg-amber-500 border-amber-500 text-white shadow-2xs'
                          : 'bg-white border-slate-200 hover:border-amber-400 text-slate-700'
                      }`}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              </div>

              {/* Customer Details */}
              <div className="space-y-2 pt-1 border-t border-slate-100">
                <p className="text-xs font-extrabold text-slate-800">Thông tin nhận hàng</p>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={e => setCustomerName(e.target.value)}
                    placeholder="Họ tên hoặc tên Facebook *"
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={e => setCustomerPhone(e.target.value)}
                    placeholder="Số điện thoại nhận hàng *"
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <textarea
                    rows={2}
                    required
                    value={customerAddress}
                    onChange={e => setCustomerAddress(e.target.value)}
                    placeholder="Địa chỉ giao hàng chi tiết *"
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-red-500 resize-none"
                  />
                </div>
                <input
                  type="text"
                  value={orderNote}
                  onChange={e => setOrderNote(e.target.value)}
                  placeholder="Ghi chú thêm cho quán (nếu có)..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              {/* Payment Preference */}
              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                <p className="text-xs font-extrabold text-slate-800">Hình thức thanh toán</p>
                <div className="space-y-1.5 text-xs">
                  {config.depositPercent > 0 && (
                    <label
                      className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer transition ${
                        paymentPreference === 'deposit'
                          ? 'bg-red-50 border-red-400 text-red-900'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="tetPaymentPref"
                          checked={paymentPreference === 'deposit'}
                          onChange={() => setPaymentPreference('deposit')}
                          className="accent-red-600"
                        />
                        <span className="font-bold">
                          Cọc trước {config.depositPercent}% qua VietQR (Giữ lịch & giữ giá)
                        </span>
                      </div>
                      <span className="font-black text-red-700 shrink-0 ml-2">
                        {formatVND(calculateTetDeposit(subtotal, config.depositPercent, 'deposit'))}
                      </span>
                    </label>
                  )}

                  <label
                    className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer transition ${
                      paymentPreference === 'full'
                        ? 'bg-red-50 border-red-400 text-red-900'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="tetPaymentPref"
                        checked={paymentPreference === 'full'}
                        onChange={() => setPaymentPreference('full')}
                        className="accent-red-600"
                      />
                      <span className="font-bold">Chuyển khoản 100% qua VietQR</span>
                    </div>
                    <span className="font-black text-red-700 shrink-0 ml-2">
                      {formatVND(subtotal)}
                    </span>
                  </label>

                  <label
                    className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer transition ${
                      paymentPreference === 'cod'
                        ? 'bg-red-50 border-red-400 text-red-900'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="tetPaymentPref"
                        checked={paymentPreference === 'cod'}
                        onChange={() => setPaymentPreference('cod')}
                        className="accent-red-600"
                      />
                      <span className="font-bold">Thanh toán khi nhận hàng (COD)</span>
                    </div>
                  </label>
                </div>
              </div>

              {submitError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || !config.isOpen || cartWithLivePrices.length === 0}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-red-700 to-amber-600 hover:from-red-800 hover:to-amber-700 disabled:opacity-50 text-white font-black text-sm shadow-md flex items-center justify-center gap-2 transition active:scale-95"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? 'Đang lên bill...'
                    : `Chốt đơn & Hiện Bill (${formatVND(subtotal)})`}
                </span>
              </button>
            </div>
          </form>
        </aside>
      </div>

      {/* Mobile Floating Cart Bar */}
      {cartWithLivePrices.length > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-amber-300 px-3 py-2.5 shadow-2xl">
          <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold text-slate-500">
                Bill Tết • {totalItemsCount} phần
              </p>
              <p className="text-base font-black text-red-700">{formatVND(subtotal)}</p>
            </div>
            <button
              type="button"
              onClick={scrollToCheckout}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-red-700 to-amber-600 text-white font-extrabold text-xs sm:text-sm shadow-sm flex items-center gap-1.5 active:scale-95"
            >
              <span>Xem Bill & Đặt hàng</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Dish Detail + Variant Modal */}
      {activeDish && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveDish(null)}
        >
          <div
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="relative h-52 sm:h-60 bg-gradient-to-br from-amber-50 to-red-100 flex items-center justify-center shrink-0">
              {activeDish.imageUrl ? (
                <img
                  src={activeDish.imageUrl}
                  alt={activeDish.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-7xl">{activeDish.emoji || '🧧'}</span>
              )}
              <button
                type="button"
                onClick={() => setActiveDish(null)}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-slate-900/60 text-white flex items-center justify-center hover:bg-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
              <span className="absolute bottom-3 left-3 bg-slate-900/75 text-white text-xs font-bold px-2.5 py-1 rounded-lg">
                Món #{activeDish.stt} • {activeDish.category}
              </span>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              <div>
                <h3 className="text-lg font-black text-slate-900 leading-snug">
                  {activeDish.name}
                </h3>
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-xs font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded">
                    Quy cách: {activeDish.unit}
                  </span>
                  <span className="text-base font-black text-red-700">
                    {formatVND(modalUnitPrice)}
                  </span>
                </div>
                {activeDish.description && (
                  <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                    {activeDish.description}
                  </p>
                )}
              </div>

              {activeDish.variants && activeDish.variants.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-extrabold text-slate-700">Chọn phân loại / quy cách:</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {activeDish.variants.map(v => {
                      const selected = activeModalVariant?.id === v.id;
                      const vPrice = activeTier === 'tet' ? v.tetPrice : v.preorderPrice;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            setModalVariantId(v.id);
                            const key = `${activeDish.id}::${v.id}`;
                            const existing = cart.find(c => c.key === key);
                            if (existing) {
                              setModalQty(existing.qty);
                              setModalNote(existing.note || '');
                            } else {
                              setModalQty(1);
                              setModalNote('');
                            }
                          }}
                          className={`p-2 rounded-xl border text-left text-xs transition flex items-center justify-between ${
                            selected
                              ? 'bg-red-50 border-red-500 text-red-900 font-extrabold'
                              : 'bg-white border-slate-200 text-slate-700 font-semibold hover:border-amber-400'
                          }`}
                        >
                          <span>{v.label}</span>
                          <span className="font-black text-red-700">{formatVND(vPrice)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-xs font-extrabold text-slate-700">Số lượng:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModalQty(q => Math.max(0, Math.round((q - 1) * 100) / 100))}
                    className="w-8 h-8 rounded-lg bg-white border border-slate-300 flex items-center justify-center font-bold"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={modalQty}
                    onChange={e => setModalQty(Math.max(0, Number(e.target.value) || 0))}
                    className="w-16 text-center py-1 rounded-lg border border-slate-300 font-black text-sm bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setModalQty(q => Math.round((q + 1) * 100) / 100)}
                    className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center font-bold"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1">
                  Ghi chú cho món này (nếu có):
                </label>
                <input
                  type="text"
                  value={modalNote}
                  onChange={e => setModalNote(e.target.value)}
                  placeholder="VD: Gà chặt sẵn, không cay, chia 2 túi..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <button
                type="button"
                disabled={!config.isOpen || activeDish.isSoldOut}
                onClick={() => {
                  addOrUpdateCartLine(activeDish, 0, activeModalVariant, modalQty, modalNote.trim());
                  setActiveDish(null);
                }}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-red-700 to-amber-600 text-white font-black text-sm shadow-md active:scale-95 transition"
              >
                {modalQty > 0
                  ? `Cập nhật vào Bill (${formatVND(Math.round(modalUnitPrice * modalQty))})`
                  : 'Xóa khỏi Bill'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer's Local Order History Modal */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            className="bg-white w-full max-w-md rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xl max-h-[85vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base text-slate-900">Đơn Tết bạn đã đặt trên máy này</h3>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2">
              {myOrders.map(ord => (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => {
                    setConfirmedOrder(ord);
                    setConfirmedSavedToCloud(ord._savedToCloud !== false);
                    setShowPlainBillText(ord._savedToCloud === false);
                    setShowHistoryModal(false);
                  }}
                  className="w-full p-3 rounded-xl border border-slate-200 hover:border-red-400 text-left flex items-center justify-between gap-2 transition"
                >
                  <div>
                    <p className="font-extrabold text-sm text-slate-900">#{ord.id}</p>
                    <p className="text-xs text-slate-500">
                      Giao {ord.deliveryDateLunar} ({ord.deliveryDateSolar}) • {ord.items.length} món
                    </p>
                  </div>
                  <p className="font-black text-sm text-red-700">{formatVND(ord.subtotal)}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
