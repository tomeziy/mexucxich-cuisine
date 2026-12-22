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
  Check,
  Sparkles,
  X,
  MessageCircle,
  FileText,
  ChevronRight,
  RotateCcw,
  Download,
  Edit2,
  Truck,
  Store,
  XCircle,
} from 'lucide-react';
import type {
  TetDeliveryMethod,
  TetMenuItem,
  TetMenuVariant,
  TetPreorder,
  TetPreorderItem,
  TetStoreConfig,
} from '../types/tet';
import { DEFAULT_TET_CONFIG, INITIAL_TET_MENU_2027, TET_CATEGORIES } from '../data/tetMenu2027';
import {
  cancelPublicTetPreorderByToken,
  fetchPublicTetStorefront,
  submitPublicTetPreorder,
  updatePublicTetPreorderByToken,
} from '../services/tetSupabase';
import {
  copyTextReliable,
  formatTetBillForMessenger,
  generateTetEditToken,
  generateTetOrderCode,
  getDeliveryMethodLabel,
  getEffectiveTetItemPrice,
  getFreeShipProgress,
  getTetDishThumbnailUrl,
  isDecimalTetUnit,
  isPickupDeliveryMethod,
} from '../utils/tetOrder';
import { downloadTetBillImage, renderTetBillK80Image } from '../utils/tetBillImage';
import { formatDisplayQty, formatVND, parseQuantity } from '../utils/format';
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

interface QtyStepperProps {
  qty: number;
  isDecimal: boolean;
  onSetQty: (nextQty: number) => void;
  compact?: boolean;
}

const QtyStepper: React.FC<QtyStepperProps> = ({ qty, isDecimal, onSetQty, compact = false }) => {
  const [draft, setDraft] = useState<string>(formatDisplayQty(qty));
  const [isFocused, setIsFocused] = useState<boolean>(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(formatDisplayQty(qty));
    }
  }, [qty, isFocused]);

  const step = isDecimal ? 0.5 : 1;

  const commitDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onSetQty(0);
      return;
    }
    const parsed = parseQuantity(trimmed);
    onSetQty(parsed);
    setDraft(formatDisplayQty(parsed));
  };

  const handleStep = (delta: number) => {
    const next = Math.max(0, Math.round((qty + delta) * 1000) / 1000);
    onSetQty(next);
  };

  if (!isDecimal) {
    return (
      <div
        className={`flex items-center gap-0.5 rounded-xl p-0.5 shrink-0 ${
          compact ? 'bg-slate-100' : 'bg-red-50 border border-red-200'
        }`}
      >
        <button
          type="button"
          onClick={() => handleStep(-1)}
          className={`${
            compact ? 'w-6 h-6 bg-white text-slate-700' : 'w-7 h-7 bg-white hover:bg-red-100 text-red-700 shadow-2xs'
          } rounded-lg flex items-center justify-center font-bold`}
          aria-label="Giảm số lượng"
        >
          <Minus className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        </button>
        <span
          className={`${
            compact ? 'min-w-[24px] text-slate-900' : 'min-w-[26px] text-red-900'
          } text-center font-extrabold text-xs`}
        >
          {formatDisplayQty(qty)}
        </span>
        <button
          type="button"
          onClick={() => handleStep(1)}
          className={`${
            compact ? 'w-6 h-6 bg-white text-slate-700' : 'w-7 h-7 bg-red-600 hover:bg-red-700 text-white shadow-2xs'
          } rounded-lg flex items-center justify-center font-bold`}
          aria-label="Tăng số lượng"
        >
          <Plus className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-0.5 rounded-xl p-0.5 shrink-0 ${
        compact ? 'bg-slate-100' : 'bg-red-50 border border-red-200'
      }`}
    >
      <button
        type="button"
        onClick={() => handleStep(-step)}
        className={`${
          compact ? 'w-6 h-6 bg-white text-slate-700' : 'w-7 h-7 bg-white hover:bg-red-100 text-red-700 shadow-2xs'
        } rounded-lg flex items-center justify-center font-bold`}
        title="Giảm 0.5kg"
      >
        <Minus className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      </button>
      <input
        type="text"
        inputMode="decimal"
        value={isFocused ? draft : formatDisplayQty(qty)}
        onFocus={e => {
          setIsFocused(true);
          setDraft(formatDisplayQty(qty));
          e.currentTarget.select();
        }}
        onChange={e => {
          const val = e.target.value;
          if (/^[0-9]*[.,]?[0-9]*$/.test(val)) {
            setDraft(val);
            const normalized = val.replace(',', '.');
            if (normalized && !normalized.endsWith('.')) {
              const parsed = parseFloat(normalized);
              if (!isNaN(parsed) && parsed > 0) {
                onSetQty(Math.round(parsed * 1000) / 1000);
              }
            }
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          commitDraft(draft);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        title="Nhập số kg lẻ (VD: 0.5 hoặc 1.2)"
        className={`${
          compact ? 'w-11 py-0.5 text-[11px]' : 'w-12 py-0.5 text-xs'
        } text-center font-black text-red-900 bg-white border border-amber-300 rounded-md focus:outline-none focus:ring-1 focus:ring-red-500`}
      />
      <button
        type="button"
        onClick={() => handleStep(step)}
        className={`${
          compact ? 'w-6 h-6 bg-white text-slate-700' : 'w-7 h-7 bg-red-600 hover:bg-red-700 text-white shadow-2xs'
        } rounded-lg flex items-center justify-center font-bold`}
        title="Tăng 0.5kg"
      >
        <Plus className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      </button>
    </div>
  );
};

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
  const [deliveryMethod, setDeliveryMethod] = useState<TetDeliveryMethod>('delivery');
  const [orderNote, setOrderNote] = useState<string>('');
  const [selectedLunarDate, setSelectedLunarDate] = useState<string>('23 âm');
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string>(
    DEFAULT_TET_CONFIG.timeSlots[0] || 'Sáng (8h - 11h30)'
  );

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const [confirmedOrder, setConfirmedOrder] = useState<SavedTetOrder | null>(null);
  const [confirmedSavedToCloud, setConfirmedSavedToCloud] = useState<boolean>(true);
  const [copiedField, setCopiedField] = useState<string>('');
  const [showPlainBillText, setShowPlainBillText] = useState<boolean>(false);
  const [logoLoadError, setLogoLoadError] = useState<boolean>(false);
  const [logoPngFallback, setLogoPngFallback] = useState<boolean>(false);
  const [thumbFallbackKeys, setThumbFallbackKeys] = useState<Record<string, boolean>>({});
  const [failedImageKeys, setFailedImageKeys] = useState<Record<string, boolean>>({});
  const [editingOrderMeta, setEditingOrderMeta] = useState<{
    id: string;
    editToken: string;
    createdAt: string;
  } | null>(null);
  const [billImageUrl, setBillImageUrl] = useState<string>('');
  const [billImageFilename, setBillImageFilename] = useState<string>('Bill_Tet_Mexucxich.png');
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [cancelFeedback, setCancelFeedback] = useState<string>('');

  const baseUrl = useMemo(() => {
    const base = (import.meta as any).env?.BASE_URL || '/';
    return base.endsWith('/') ? base : `${base}/`;
  }, []);

  const resolvedLogoUrl = useMemo(() => {
    const custom = (config.logoUrl || '').trim();
    if (custom) return custom;
    return `${baseUrl}${logoPngFallback ? 'tet-logo.png' : 'tet-logo.webp'}`;
  }, [config.logoUrl, baseUrl, logoPngFallback]);

  useEffect(() => {
    setLogoLoadError(false);
    setLogoPngFallback(false);
  }, [config.logoUrl]);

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

  const freeShipProgress = useMemo(
    () => getFreeShipProgress(subtotal, config.freeShipThreshold || 2000000),
    [subtotal, config.freeShipThreshold]
  );

  useEffect(() => {
    let active = true;
    if (!confirmedOrder) {
      setBillImageUrl('');
      return;
    }
    renderTetBillK80Image(confirmedOrder, config)
      .then(res => {
        if (!active) return;
        setBillImageUrl(res.dataUrl);
        setBillImageFilename(res.filename);
      })
      .catch(() => {
        if (active) setBillImageUrl('');
      });
    return () => {
      active = false;
    };
  }, [confirmedOrder, config]);

  const categoriesAvailable = useMemo(() => {
    const baseCats =
      Array.isArray(config.categories) && config.categories.length > 0
        ? config.categories
        : [...TET_CATEGORIES];
    const set = new Set(menuItems.filter(m => m.isActive).map(m => m.category));
    const ordered: string[] = [];
    for (const c of baseCats) {
      if (set.has(c) && !ordered.includes(c)) ordered.push(c);
    }
    for (const c of set) {
      if (!ordered.includes(c)) ordered.push(c);
    }
    return ordered;
  }, [menuItems, config.categories]);

  const filteredDishes = useMemo(() => {
    const q = removeVietnameseTones(searchQuery.trim().toLowerCase());
    return menuItems
      .filter(item => item.isActive)
      .filter(item => {
        if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
        if (!q) return true;
        const variantLabels = (item.variants || []).map(v => v.label).join(' ');
        const haystack = removeVietnameseTones(
          `${item.stt} ${item.name} ${variantLabels} ${item.unit} ${item.category}`.toLowerCase()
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
            ? Math.round(exactQty * 1000) / 1000
            : Math.round((current.qty + qtyDelta) * 1000) / 1000;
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
          qty: Math.round(initQty * 1000) / 1000,
          unitPrice,
          imageUrl: dish.imageUrl,
          emoji: dish.emoji,
          note: note || '',
        },
      ];
    });
  };

  const getDishVariantCartQty = (dishId: string, variantId?: string): number => {
    const targetKey = variantId ? `${dishId}::${variantId}` : dishId;
    const found = cartWithLivePrices.find(l => l.key === targetKey);
    return found ? found.qty : 0;
  };

  const getDishTotalCartQty = (dishId: string): number => {
    return Math.round(
      cartWithLivePrices
        .filter(l => l.itemId === dishId)
        .reduce((s, l) => s + l.qty, 0) * 1000
    ) / 1000;
  };

  const startEditingSavedOrder = (ord: SavedTetOrder) => {
    const itemMap = new Map(menuItems.map(m => [m.id, m]));
    const loadedCart: CartLine[] = (ord.items || []).map(it => {
      const dish = itemMap.get(it.itemId);
      const key = it.variantId ? `${it.itemId}::${it.variantId}` : it.itemId;
      return {
        key,
        itemId: it.itemId,
        stt: dish?.stt ?? it.stt,
        name: dish?.name ?? it.name,
        variantId: it.variantId,
        variantLabel: it.variantLabel,
        unit: dish?.unit ?? it.unit,
        qty: Number(it.qty) || 1,
        unitPrice: dish
          ? getEffectiveTetItemPrice(dish, activeTier, it.variantId)
          : Number(it.unitPrice) || 0,
        imageUrl: dish?.imageUrl,
        emoji: dish?.emoji,
        note: it.note || '',
      };
    });

    const detectedMethod: TetDeliveryMethod =
      ord.deliveryMethod ||
      (ord.customerAddress?.includes('Đội Cấn')
        ? 'pickup_doi_can'
        : ord.customerAddress?.includes('Long Biên') && ord.customerAddress?.startsWith('Tự qua lấy')
        ? 'pickup_long_bien'
        : 'delivery');

    setCart(loadedCart);
    setCustomerName(ord.customerName || '');
    setCustomerPhone(ord.customerPhone || '');
    setDeliveryMethod(detectedMethod);
    if (detectedMethod === 'delivery') {
      setCustomerAddress(ord.customerAddress || '');
    }
    if (ord.deliveryDateLunar) {
      setSelectedLunarDate(ord.deliveryDateLunar);
    }
    if (ord.deliveryTimeSlot && config.timeSlots.includes(ord.deliveryTimeSlot)) {
      setSelectedTimeSlot(ord.deliveryTimeSlot);
    }
    setOrderNote(ord.note || '');
    setSubmitError('');
    setEditingOrderMeta(
      ord.editToken
        ? { id: ord.id, editToken: ord.editToken, createdAt: ord.createdAt }
        : null
    );
    setConfirmedOrder(null);
    setShowHistoryModal(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    const isPickup = isPickupDeliveryMethod(deliveryMethod);
    if (!isPickup && !customerAddress.trim()) {
      setSubmitError('Vui lòng nhập Địa chỉ nhận hàng chi tiết (hoặc chọn Tự qua lấy tại Đội Cấn / Long Biên)!');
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

    const effectiveAddress = isPickup
      ? getDeliveryMethodLabel(deliveryMethod)
      : customerAddress.trim();
    const effectiveTimeSlot = isPickup
      ? 'Thống nhất giờ với shop'
      : selectedTimeSlot;

    const editToken = editingOrderMeta?.editToken || generateTetEditToken();

    const order: TetPreorder = {
      id: editingOrderMeta?.id || generateTetOrderCode(),
      createdAt: editingOrderMeta?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerAddress: effectiveAddress,
      deliveryMethod,
      editToken,
      deliveryDateLunar: chosenDateObj?.lunar || selectedLunarDate,
      deliveryDateSolar: chosenDateObj?.solar || '',
      deliveryTimeSlot: effectiveTimeSlot,
      items: preorderItems,
      priceTier: activeTier,
      subtotal,
      depositAmount: 0,
      depositPaid: false,
      paymentPreference: 'cod',
      note: orderNote.trim(),
      status: 'new',
    };

    setIsSubmitting(true);

    if (editingOrderMeta) {
      const upd = await updatePublicTetPreorderByToken(order, editingOrderMeta.editToken);
      setIsSubmitting(false);

      if (!upd.success && !upd.rpcMissing) {
        setSubmitError(
          upd.error ||
            'Không cập nhật được đơn trên Cloud. Bạn có thể hủy chế độ sửa để lên bill mới hoặc nhắn Hằng nhé!'
        );
        return;
      }

      const finalEditedOrder: SavedTetOrder = {
        ...order,
        items: upd.updatedItems || order.items,
        subtotal: upd.updatedSubtotal ?? order.subtotal,
        _savedToCloud: upd.success,
      };

      setConfirmedOrder(finalEditedOrder);
      setConfirmedSavedToCloud(upd.success);
      setShowPlainBillText(!upd.success);
      setEditingOrderMeta(null);
      setCart([]);
      localStorage.removeItem(DRAFT_CART_KEY);

      setMyOrders(prev => {
        const next = [finalEditedOrder, ...prev.filter(o => o.id !== finalEditedOrder.id)].slice(0, 15);
        try {
          localStorage.setItem(MY_ORDERS_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const res = await submitPublicTetPreorder(order);
    setIsSubmitting(false);

    const finalOrder: SavedTetOrder = {
      ...order,
      id: res.orderId || order.id,
      _savedToCloud: res.savedToCloud,
    };

    if (!res.savedToCloud && res.error !== 'TABLES_MISSING') {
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

  const handleClearDraftBill = () => {
    if (cart.length === 0 && !editingOrderMeta) return;
    if (!window.confirm('Xóa toàn bộ món đang chọn trong bill?')) return;
    setCart([]);
    localStorage.removeItem(DRAFT_CART_KEY);
    setEditingOrderMeta(null);
    setOrderNote('');
    setSubmitError('');
  };

  const handleRemoveOrderFromLocalHistory = (orderId: string) => {
    setMyOrders(prev => {
      const next = prev.filter(o => o.id !== orderId);
      try {
        localStorage.setItem(MY_ORDERS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    if (confirmedOrder?.id === orderId) {
      setConfirmedOrder(null);
      setCancelFeedback('');
    }
  };

  const handleCancelSubmittedOrder = async (ord: SavedTetOrder) => {
    if (ord.status === 'cancelled') return;
    if (
      !window.confirm(
        `Bạn chắc chắn muốn hủy Bill #${ord.id}? Sau khi hủy đơn sẽ không được chuẩn bị nữa.`
      )
    ) {
      return;
    }

    setCancelFeedback('');
    setIsCancelling(true);
    let rpcMissing = false;

    if (ord.editToken && ord._savedToCloud !== false) {
      const res = await cancelPublicTetPreorderByToken(ord.id, ord.editToken);
      if (!res.success && !res.rpcMissing) {
        setIsCancelling(false);
        const msg =
          res.error ||
          'Không hủy được đơn trên hệ thống. Bạn vui lòng nhắn trực tiếp cho Hằng nhé!';
        setCancelFeedback(msg);
        window.alert(msg);
        return;
      }
      rpcMissing = Boolean(res.rpcMissing);
    }

    const cancelledAt = new Date().toISOString();
    const updatedOrder: SavedTetOrder = {
      ...ord,
      status: 'cancelled',
      updatedAt: cancelledAt,
    };

    setMyOrders(prev => {
      const next = prev.map(o => (o.id === ord.id ? updatedOrder : o));
      try {
        localStorage.setItem(MY_ORDERS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    if (confirmedOrder?.id === ord.id) {
      setConfirmedOrder(updatedOrder);
    }
    if (editingOrderMeta?.id === ord.id) {
      setEditingOrderMeta(null);
      setCart([]);
      localStorage.removeItem(DRAFT_CART_KEY);
    }

    setIsCancelling(false);
    setCancelFeedback(
      rpcMissing
        ? `Đã đánh dấu hủy trên máy. Để chắc chắn, bạn nhắn báo Hằng mã #${ord.id} giúp shop nhé!`
        : `Đã hủy đơn #${ord.id} thành công trên hệ thống bếp.`
    );
  };

  // =========================================================================
  // CONFIRMED ORDER BILL + K80 PNG IMAGE + EDIT/CANCEL BILL VIEW
  // =========================================================================
  if (confirmedOrder) {
    const messengerText = formatTetBillForMessenger(confirmedOrder, config);
    const confirmedFreeShip = getFreeShipProgress(
      confirmedOrder.subtotal,
      config.freeShipThreshold || 2000000
    );
    const isConfirmedPickup = isPickupDeliveryMethod(confirmedOrder.deliveryMethod);
    const isConfirmedCancelled = confirmedOrder.status === 'cancelled';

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
              onClick={() => {
                setConfirmedOrder(null);
                setCancelFeedback('');
              }}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold transition"
            >
              Về Menu
            </button>
          </div>
        </div>

        <div className="max-w-2xl mx-auto px-3 sm:px-4 pt-5 space-y-4">
          {isConfirmedCancelled ? (
            <div className="bg-white rounded-2xl border-2 border-rose-200 shadow-sm p-4 sm:p-5 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
                <XCircle className="w-7 h-7" />
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-rose-900">
                Đơn #{confirmedOrder.id} đã được hủy
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                {cancelFeedback ||
                  'Đơn này đã được hủy và sẽ không còn tính trong danh sách chuẩn bị hàng của shop.'}
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm p-4 sm:p-5 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                Đã ghi nhận Bill đặt Tết #{confirmedOrder.id}!
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                {confirmedSavedToCloud
                  ? 'Đơn đã gửi về hệ thống bếp Mexucxich Cuisine. Hãy tải ảnh Bill bên dưới gửi vào inbox để shop chốt đơn & giao/thu tiền trực tiếp nhé!'
                  : 'Bill đã được tạo xong! Hãy tải ảnh Bill hoặc copy nội dung bên dưới gửi inbox cho Hằng xác nhận ngay nhé.'}
              </p>
            </div>
          )}

          {cancelFeedback && !isConfirmedCancelled && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
              {cancelFeedback}
            </div>
          )}

          {/* Primary Action Strip: Download + Edit + Cancel (Active) OR Delete History + New Order (Cancelled) */}
          {isConfirmedCancelled ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleRemoveOrderFromLocalHistory(confirmedOrder.id)}
                className="py-3.5 px-4 rounded-2xl bg-white border-2 border-rose-300 hover:bg-rose-50 text-rose-700 font-black text-sm shadow-xs flex items-center justify-center gap-2 transition active:scale-95"
              >
                <Trash2 className="w-4 h-4" />
                <span>Xóa khỏi lịch sử máy</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setConfirmedOrder(null);
                  setCancelFeedback('');
                  setOrderNote('');
                }}
                className="py-3.5 px-4 rounded-2xl bg-gradient-to-r from-red-700 to-amber-600 text-white font-black text-sm shadow-md flex items-center justify-center gap-2 transition active:scale-95"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Đặt đơn mới</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={!billImageUrl}
                onClick={() => downloadTetBillImage(billImageUrl, billImageFilename)}
                className="sm:col-span-1 py-3.5 px-3 rounded-2xl bg-gradient-to-r from-red-700 to-amber-600 hover:from-red-800 hover:to-amber-700 disabled:opacity-50 text-white font-black text-xs sm:text-sm shadow-md flex items-center justify-center gap-1.5 transition active:scale-95"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Tải ảnh Bill</span>
              </button>

              <button
                type="button"
                onClick={() => startEditingSavedOrder(confirmedOrder)}
                className="py-3.5 px-3 rounded-2xl bg-white border-2 border-amber-500 hover:bg-amber-50 text-amber-950 font-black text-xs sm:text-sm shadow-xs flex items-center justify-center gap-1.5 transition active:scale-95"
              >
                <Edit2 className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Chỉnh sửa đơn</span>
              </button>

              <button
                type="button"
                disabled={isCancelling}
                onClick={() => handleCancelSubmittedOrder(confirmedOrder)}
                className="py-3.5 px-3 rounded-2xl bg-white border-2 border-rose-300 hover:bg-rose-50 disabled:opacity-50 text-rose-700 font-black text-xs sm:text-sm shadow-xs flex items-center justify-center gap-1.5 transition active:scale-95"
              >
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{isCancelling ? 'Đang hủy...' : 'Hủy đơn này'}</span>
              </button>
            </div>
          )}

          {/* Styled Interactive Bill Card */}
          <div className="bg-white rounded-2xl border-2 border-amber-300 shadow-md overflow-hidden">
            <div className="bg-amber-50 px-4 py-3 border-b border-dashed border-amber-300 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-[11px] uppercase font-bold text-amber-800 tracking-wider">
                  BILL ĐẶT ĐỒ TẾT 2027
                </p>
                <p className="text-base font-black text-slate-900">#{confirmedOrder.id}</p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-bold">
                {isConfirmedPickup ? 'Lấy' : 'Giao'} {confirmedOrder.deliveryDateLunar} ({confirmedOrder.deliveryDateSolar})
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
                  <p className="text-slate-500 text-[11px]">Hình thức & Địa điểm nhận hàng</p>
                  <p className="font-semibold text-slate-800">
                    {isConfirmedPickup
                      ? `${getDeliveryMethodLabel(confirmedOrder.deliveryMethod)} (giờ giấc thống nhất riêng với shop)`
                      : confirmedOrder.customerAddress}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-slate-500 text-[11px]">Ngày nhận hàng dự kiến</p>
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
                        {formatDisplayQty(it.qty)} × {formatVND(it.unitPrice)}
                      </p>
                      {it.note && <p className="text-xs text-amber-700 italic">Ghi chú: {it.note}</p>}
                    </div>
                    <p className="font-extrabold text-slate-900 shrink-0">
                      {formatVND(it.lineTotal)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t-2 border-slate-200 space-y-2">
                <div className="flex justify-between items-center text-sm">
                  <span className="font-semibold text-slate-600">Tổng tiền hàng (chưa gồm ship):</span>
                  <span className="font-black text-lg text-slate-900">{formatVND(confirmedOrder.subtotal)}</span>
                </div>
                <div
                  className={`p-2.5 rounded-xl text-xs border ${
                    confirmedFreeShip.isFreeShip
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  <p className="font-bold">
                    {confirmedFreeShip.isFreeShip
                      ? `Đơn hàng đã đủ điều kiện FREESHIP (từ ${formatVND(confirmedFreeShip.threshold)})!`
                      : `Chưa gồm phí ship (cần mua thêm ${formatVND(confirmedFreeShip.remaining)} để được Freeship).`}
                  </p>
                  <p className="text-[11px] opacity-85 mt-0.5">
                    {config.shipPolicyNote ||
                      'Ship 30k (5 quận nội thành cũ & Long Biên), 40k (các quận còn lại) — Shop chốt riêng qua inbox.'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Monochrome K80 PNG Preview for direct saving / iOS long-press */}
          {!isConfirmedCancelled && billImageUrl && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-xs sm:text-sm text-slate-900">
                    Ảnh Bill chuẩn in bán hàng (K80)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Trên điện thoại, bạn có thể nhấn giữ trực tiếp vào ảnh để "Lưu về Ảnh" rồi gửi inbox cho shop.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => downloadTetBillImage(billImageUrl, billImageFilename)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0 flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải PNG</span>
                </button>
              </div>
              <div className="bg-slate-100 rounded-xl p-3 flex justify-center border border-slate-200">
                <img
                  src={billImageUrl}
                  alt={`Ảnh Bill Tết #${confirmedOrder.id}`}
                  className="max-w-[300px] w-full h-auto rounded-lg shadow-sm border border-slate-300 bg-white"
                />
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
                    width={64}
                    height={64}
                    decoding="async"
                    fetchPriority="high"
                    onError={() => {
                      if (!config.logoUrl && !logoPngFallback) {
                        setLogoPngFallback(true);
                      } else {
                        setLogoLoadError(true);
                      }
                    }}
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

      {editingOrderMeta && (
        <div className="max-w-7xl mx-auto px-3 sm:px-5 pt-4">
          <div className="bg-amber-100 border-2 border-amber-500 text-amber-950 rounded-2xl p-3.5 text-xs sm:text-sm font-bold flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2">
              <Edit2 className="w-4 h-4 text-red-700 shrink-0" />
              <span>
                Đang chỉnh sửa Bill <span className="font-black text-red-700">#{editingOrderMeta.id}</span> — Thay đổi món/số lượng rồi bấm "Lưu cập nhật Bill" bên giỏ hàng.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingOrderMeta(null);
                setCart([]);
              }}
              className="px-3 py-1 rounded-lg bg-white border border-amber-400 text-amber-950 text-xs font-extrabold hover:bg-amber-50"
            >
              Hủy sửa
            </button>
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
                      const isDecimal = isDecimalTetUnit(dish.unit, dish.name);
                      const qtyInCart = getDishTotalCartQty(dish.id);
                      const savings =
                        activeTier === 'preorder' && dish.tetPrice > dish.preorderPrice
                          ? dish.tetPrice - dish.preorderPrice
                          : 0;

                      return (
                        <div
                          key={dish.id}
                          className={`bg-white rounded-2xl border transition overflow-hidden flex flex-col gap-2.5 p-3 ${
                            qtyInCart > 0
                              ? 'border-red-400 ring-1 ring-red-200 shadow-sm'
                              : 'border-slate-200/90 hover:border-amber-300 shadow-2xs'
                          } ${dish.isSoldOut ? 'opacity-60' : ''}`}
                        >
                          <div className="flex gap-3">
                            {/* Image / Emoji Thumbnail */}
                            <button
                              type="button"
                              onClick={() => openDishModal(dish)}
                              className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-gradient-to-br from-amber-50 to-red-50 border border-amber-200/70 shrink-0 overflow-hidden flex items-center justify-center relative group"
                              title="Bấm để xem ảnh & thêm ghi chú món"
                            >
                              {dish.imageUrl && !failedImageKeys[dish.id] ? (
                                <img
                                  src={
                                    thumbFallbackKeys[dish.id]
                                      ? dish.imageUrl
                                      : getTetDishThumbnailUrl(dish.imageUrl)
                                  }
                                  alt={dish.name}
                                  width={96}
                                  height={96}
                                  decoding="async"
                                  loading="lazy"
                                  onError={() => {
                                    const thumbUrl = getTetDishThumbnailUrl(dish.imageUrl);
                                    if (!thumbFallbackKeys[dish.id] && thumbUrl !== dish.imageUrl) {
                                      setThumbFallbackKeys(prev => ({ ...prev, [dish.id]: true }));
                                    } else {
                                      setFailedImageKeys(prev => ({ ...prev, [dish.id]: true }));
                                    }
                                  }}
                                  className="w-full h-full object-cover group-hover:scale-105 transition"
                                />
                              ) : (
                                <span className="text-3xl sm:text-4xl">{dish.emoji || '🧧'}</span>
                              )}
                              <span className="absolute top-1 left-1 bg-slate-900/75 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md">
                                #{dish.stt}
                              </span>
                            </button>

                            {/* Dish Details & Quick Controls (NO descriptions) */}
                            <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                              <div>
                                <button
                                  type="button"
                                  onClick={() => openDishModal(dish)}
                                  className="text-left font-extrabold text-sm text-slate-900 hover:text-red-700 leading-snug line-clamp-2 transition"
                                >
                                  {dish.name}
                                </button>
                                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                  <span className="text-[11px] font-bold text-amber-800 bg-amber-100/80 px-1.5 py-0.5 rounded">
                                    {dish.unit}
                                  </span>
                                  {isDecimal && (
                                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                                      Nhập kg lẻ
                                    </span>
                                  )}
                                  {hasVariants && (
                                    <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                      {dish.variants!.length} phân loại
                                    </span>
                                  )}
                                  {dish.isSoldOut && (
                                    <span className="text-[10px] font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded">
                                      Hết hàng
                                    </span>
                                  )}
                                </div>
                              </div>

                              {!hasVariants && (
                                <div className="flex items-end justify-between gap-2 pt-1">
                                  <div>
                                    <p className="font-black text-red-700 text-sm sm:text-base leading-none">
                                      {formatVND(effectivePrice)}
                                    </p>
                                    {savings > 0 && (
                                      <p className="text-[10px] text-slate-400 line-through mt-0.5">
                                        Giá Tết: {formatVND(dish.tetPrice)}
                                      </p>
                                    )}
                                  </div>

                                  {!dish.isSoldOut && config.isOpen && (
                                    qtyInCart > 0 ? (
                                      <QtyStepper
                                        qty={qtyInCart}
                                        isDecimal={isDecimal}
                                        onSetQty={nextQty =>
                                          addOrUpdateCartLine(dish, 0, undefined, nextQty)
                                        }
                                      />
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => addOrUpdateCartLine(dish, isDecimal ? 0.5 : 1)}
                                        className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-red-600 hover:text-white text-amber-950 text-xs font-extrabold transition active:scale-95 shrink-0 flex items-center gap-1"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>{isDecimal ? 'Chọn 0.5kg' : 'Chọn'}</span>
                                      </button>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* 1B Inline Multi-Variant Selection Rows */}
                          {hasVariants && (
                            <div className="pt-2 border-t border-dashed border-amber-200 space-y-1.5">
                              {dish.variants!.map(variant => {
                                const vPrice = getEffectiveTetItemPrice(dish, activeTier, variant.id);
                                const vTetPrice = getEffectiveTetItemPrice(dish, 'tet', variant.id);
                                const vQty = getDishVariantCartQty(dish.id, variant.id);
                                return (
                                  <div
                                    key={variant.id}
                                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-xs transition ${
                                      vQty > 0
                                        ? 'bg-red-50/70 border-red-300'
                                        : 'bg-amber-50/40 border-slate-200/80'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="font-bold text-slate-900 truncate">{variant.label}</p>
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-black text-red-700">{formatVND(vPrice)}</span>
                                        {activeTier === 'preorder' && vTetPrice > vPrice && (
                                          <span className="text-[10px] text-slate-400 line-through">
                                            {formatVND(vTetPrice)}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    {!dish.isSoldOut && config.isOpen && (
                                      vQty > 0 ? (
                                        <QtyStepper
                                          qty={vQty}
                                          isDecimal={isDecimal}
                                          onSetQty={nextQty =>
                                            addOrUpdateCartLine(dish, 0, variant, nextQty)
                                          }
                                        />
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => addOrUpdateCartLine(dish, 1, variant)}
                                          className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-red-600 hover:text-white hover:border-red-600 text-amber-950 font-extrabold text-[11px] flex items-center gap-1 shrink-0 transition active:scale-95"
                                        >
                                          <Plus className="w-3 h-3" />
                                          <span>Chọn</span>
                                        </button>
                                      )
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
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
                    {editingOrderMeta
                      ? `ĐANG SỬA BILL #${editingOrderMeta.id}`
                      : 'BILL ĐẶT ĐỒ TẾT CỦA BẠN'}
                  </h2>
                  <p className="text-[11px] text-amber-100">
                    {editingOrderMeta
                      ? 'Sửa xong bấm Lưu cập nhật để thay đổi đúng đơn này'
                      : 'Chọn món xong là tự thành bill chi tiết'}
                  </p>
                </div>
              </div>
              {cartWithLivePrices.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearDraftBill}
                    className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 transition"
                    title="Xóa toàn bộ món đang chọn"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Xóa hết</span>
                  </button>
                  <span className="bg-white text-red-700 font-black text-xs px-2.5 py-1 rounded-full">
                    {formatDisplayQty(totalItemsCount)} phần
                  </span>
                </div>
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
                        <QtyStepper
                          compact
                          qty={line.qty}
                          isDecimal={isDecimalTetUnit(line.unit, line.name)}
                          onSetQty={nextQty =>
                            setCart(prev =>
                              nextQty <= 0
                                ? prev.filter(c => c.key !== line.key)
                                : prev.map(c =>
                                    c.key === line.key ? { ...c, qty: nextQty } : c
                                  )
                            )
                          }
                        />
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

              {/* Totals Summary & Free-ship Nudge (2,000,000đ) */}
              <div className="space-y-2">
                <div className="bg-amber-50/80 rounded-xl p-3 border border-amber-200 flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase text-amber-900">
                    Tổng tiền hàng (chưa gồm ship)
                  </span>
                  <span className="text-xl font-black text-red-700">
                    {formatVND(subtotal)}
                  </span>
                </div>

                <div
                  className={`rounded-xl p-2.5 border text-xs space-y-1.5 ${
                    freeShipProgress.isFreeShip
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-sky-50 border-sky-200 text-sky-950'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span className="flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 shrink-0" />
                      {freeShipProgress.isFreeShip ? (
                        <span>Tuyệt vời! Đơn của bạn đã được FREESHIP!</span>
                      ) : (
                        <span>
                          Bạn cần mua thêm{' '}
                          <b className="text-red-700">{formatVND(freeShipProgress.remaining)}</b> nữa để được FREESHIP
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-white/80 rounded-full overflow-hidden border border-black/5">
                    <div
                      className={`h-full transition-all duration-300 ${
                        freeShipProgress.isFreeShip ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${freeShipProgress.progressPercent}%` }}
                    />
                  </div>
                  <p className="text-[11px] opacity-85 leading-snug">
                    {config.shipPolicyNote ||
                      'Đơn từ 2.000.000đ Freeship • Ship 30k (5 quận nội thành cũ & Long Biên) • 40k (các quận còn lại) — Shop chốt riêng với bạn sau, không cộng sẵn vào bill.'}
                  </p>
                </div>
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

              {/* Delivery Method Selector (Giao tận nơi / Tự qua lấy Đội Cấn / Long Biên) */}
              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                <p className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Store className="w-4 h-4 text-red-600" />
                  <span>Hình thức nhận hàng</span>
                </p>
                <div className="grid grid-cols-1 gap-1.5 text-xs">
                  {(
                    [
                      { id: 'delivery', label: 'Giao hàng tận nơi (ship theo quận)' },
                      { id: 'pickup_doi_can', label: 'Tự qua lấy tại Đội Cấn' },
                      { id: 'pickup_long_bien', label: 'Tự qua lấy tại Long Biên' },
                    ] as const
                  ).map(opt => {
                    const active = deliveryMethod === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDeliveryMethod(opt.id)}
                        className={`px-3 py-2 rounded-xl border text-left font-bold flex items-center justify-between transition ${
                          active
                            ? 'bg-red-50 border-red-500 text-red-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-amber-400'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="w-3.5 h-3.5 text-red-700 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Time Slot Picker (only when delivery) */}
              {!isPickupDeliveryMethod(deliveryMethod) ? (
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
              ) : (
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-950 font-semibold">
                  Bạn đã chọn <b>{getDeliveryMethodLabel(deliveryMethod)}</b>. Địa chỉ cụ thể & giờ qua lấy sẽ thống nhất riêng trực tiếp với shop qua inbox.
                </div>
              )}

              {/* Customer Details */}
              <div className="space-y-2 pt-1 border-t border-slate-100">
                <p className="text-xs font-extrabold text-slate-800">Thông tin liên hệ</p>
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
                    placeholder="Số điện thoại liên hệ *"
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
                {!isPickupDeliveryMethod(deliveryMethod) && (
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
                )}
                <input
                  type="text"
                  value={orderNote}
                  onChange={e => setOrderNote(e.target.value)}
                  placeholder="Ghi chú thêm cho quán (nếu có)..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                />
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
                    ? 'Đang lưu bill...'
                    : editingOrderMeta
                    ? `Lưu cập nhật Bill #${editingOrderMeta.id} (${formatVND(subtotal)})`
                    : `Chốt Bill Đặt Hàng (${formatVND(subtotal)})`}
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
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-slate-500 truncate">
                {formatDisplayQty(totalItemsCount)} phần •{' '}
                {freeShipProgress.isFreeShip ? (
                  <span className="text-emerald-700 font-extrabold">Đã đủ Freeship!</span>
                ) : (
                  <span className="text-amber-800">
                    Thêm {formatVND(freeShipProgress.remaining)} để Freeship
                  </span>
                )}
              </p>
              <p className="text-base font-black text-red-700">{formatVND(subtotal)}</p>
            </div>
            <button
              type="button"
              onClick={scrollToCheckout}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-red-700 to-amber-600 text-white font-extrabold text-xs sm:text-sm shadow-sm flex items-center gap-1.5 active:scale-95 shrink-0"
            >
              <span>{editingOrderMeta ? 'Lưu sửa Bill' : 'Xem Bill & Đặt'}</span>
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
            <div className="relative h-64 sm:h-72 bg-gradient-to-br from-amber-50 via-stone-100 to-red-50 flex items-center justify-center shrink-0 p-2">
              {activeDish.imageUrl && !failedImageKeys[`modal_${activeDish.id}`] ? (
                <img
                  src={activeDish.imageUrl}
                  alt={activeDish.name}
                  decoding="async"
                  onError={() =>
                    setFailedImageKeys(prev => ({ ...prev, [`modal_${activeDish.id}`]: true }))
                  }
                  className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg"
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
                <span className="text-xs font-extrabold text-slate-700">
                  Số lượng{isDecimalTetUnit(activeDish.unit, activeDish.name) ? ' (nhập kg lẻ được)' : ''}:
                </span>
                <QtyStepper
                  qty={modalQty}
                  isDecimal={isDecimalTetUnit(activeDish.unit, activeDish.name)}
                  onSetQty={setModalQty}
                />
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
              {myOrders.map(ord => {
                const isOrdCancelled = ord.status === 'cancelled';
                return (
                  <div
                    key={ord.id}
                    className={`w-full p-3 rounded-xl border flex items-center justify-between gap-2 transition ${
                      isOrdCancelled
                        ? 'border-rose-200 bg-rose-50/40'
                        : 'border-slate-200 hover:border-red-400'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmedOrder(ord);
                        setConfirmedSavedToCloud(ord._savedToCloud !== false);
                        setShowPlainBillText(ord._savedToCloud === false);
                        setCancelFeedback('');
                        setShowHistoryModal(false);
                      }}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className={`font-extrabold text-sm ${isOrdCancelled ? 'line-through text-slate-500' : 'text-slate-900'}`}>
                          #{ord.id}
                        </p>
                        {isOrdCancelled && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                            Đã hủy
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {ord.deliveryDateLunar} ({ord.deliveryDateSolar}) • {ord.items.length} món •{' '}
                        <b className="text-red-700">{formatVND(ord.subtotal)}</b>
                      </p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isOrdCancelled && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditingSavedOrder(ord)}
                            className="px-2 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 font-extrabold text-xs flex items-center gap-1"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>Sửa</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelSubmittedOrder(ord)}
                            className="px-2 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold text-xs flex items-center gap-1"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Hủy</span>
                          </button>
                        </>
                      )}
                      {isOrdCancelled && (
                        <button
                          type="button"
                          onClick={() => handleRemoveOrderFromLocalHistory(ord.id)}
                          className="px-2 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-rose-300 text-rose-600 font-bold text-xs flex items-center gap-1"
                          title="Xóa khỏi lịch sử máy"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Xóa</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
