import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Gift,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  ShoppingBag,
  UtensilsCrossed,
  ChefHat,
  Search,
  Printer,
  CheckCircle2,
  XCircle,
  Plus,
  Edit2,
  Trash2,
  Upload,
  Download,
  Database,
  X,
  Save,
  Eye,
  EyeOff,
  Camera,
  UserCheck,
  UserPlus,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  Users,
  Bell,
  BellOff,
  Volume2,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { Customer, Order } from '../types';
import type {
  TetDeliveryMethod,
  TetMenuItem,
  TetMenuVariant,
  TetPreorder,
  TetPreorderItem,
  TetPreorderStatus,
  TetStoreConfig,
} from '../types/tet';
import { DEFAULT_TET_CONFIG, INITIAL_TET_MENU_2027, TET_CATEGORIES } from '../data/tetMenu2027';
import {
  TET_SCHEMA_UPGRADE_SQL,
  deleteTetMenuItemFromCloud,
  deleteTetPreorderFromCloud,
  fetchAdminTetData,
  fetchAdminTetPreordersOnly,
  reoptimizeLegacyTetDishImages,
  saveTetConfigToCloud,
  seedTetMenuToCloud,
  subscribeToTetPreordersRealtime,
  updateTetPreorderInCloud,
  uploadTetDishImage,
  upsertTetMenuItemToCloud,
} from '../services/tetSupabase';
import {
  aggregateDailyCustomerSummary,
  aggregateKitchenSummaryByDate,
  convertTetPreorderToPosOrderPayload,
  copyTextReliable,
  getDeliveryMethodLabel,
  getEffectiveTetItemPrice,
  getTetDishThumbnailUrl,
  isDecimalTetUnit,
  isLegacyNonWebpTetStorageImage,
  isPickupDeliveryMethod,
} from '../utils/tetOrder';
import {
  analyzeCustomerFieldDiffs,
  resolveTetPreorderCustomer,
} from '../utils/tetCustomerMatcher';
import { downloadTetBillImage, renderTetBillK80Image } from '../utils/tetBillImage';
import {
  TET_SOUND_PRESETS,
  getTetSoundSettings,
  playSoundPreset,
  playTingTingSound,
  resetTetSoundSettings,
  saveTetSoundSettings,
  type TetRealtimeAlertKind,
  type TetSoundPresetId,
  type TetSoundSettings,
  type TetSoundVolume,
} from '../utils/tetNotificationSound';
import { formatDisplayQty, formatVND, parseQuantity } from '../utils/format';
import { removeVietnameseTones } from '../utils/vietnamese';
import { normalizeVietnamesePhone } from '../utils/excel';
import { CustomerCombobox } from '../components/pos/CustomerCombobox';
import { ReceiptModal } from '../components/pos/ReceiptModal';

type AdminTab = 'orders' | 'kitchen' | 'menu';

interface CustomerLinkDraft {
  mode: 'existing' | 'new';
  customerId?: string;
  showPicker?: boolean;
  addPhone2: boolean;
  addAddr2: boolean;
}

const STATUS_META: Record<
  TetPreorderStatus,
  { label: string; badgeClass: string }
> = {
  new: { label: 'Mới đặt', badgeClass: 'bg-rose-100 text-rose-800 border-rose-200' },
  confirmed: { label: 'Đã chốt', badgeClass: 'bg-sky-100 text-sky-800 border-sky-200' },
  deposited: { label: 'Đã cọc', badgeClass: 'bg-amber-100 text-amber-800 border-amber-200' },
  pushed_to_pos: { label: 'Đã đẩy POS', badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  cancelled: { label: 'Đã hủy', badgeClass: 'bg-slate-100 text-slate-500 border-slate-200' },
};

export const TetAdminPage: React.FC = () => {
  const {
    customers,
    addCustomer,
    addCustomerSecondaryPhone,
    addCustomerExtraAddress,
    createOrder,
    receiptSettings,
    currentUser,
  } = useStore();
  const isAdmin = currentUser?.role === 'admin';

  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [config, setConfig] = useState<TetStoreConfig>(DEFAULT_TET_CONFIG);
  const [menuItems, setMenuItems] = useState<TetMenuItem[]>(INITIAL_TET_MENU_2027);
  const [preorders, setPreorders] = useState<TetPreorder[]>([]);
  const [tablesMissing, setTablesMissing] = useState<boolean>(false);
  const [cloudItemCount, setCloudItemCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string>('');
  const [soundSettings, setSoundSettings] = useState<TetSoundSettings>(() => getTetSoundSettings());
  const [showSoundModal, setShowSoundModal] = useState<boolean>(false);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  // Orders filter, customer resolution drafts & owner edit modal
  const [orderSearch, setOrderSearch] = useState<string>('');
  const [orderDateFilter, setOrderDateFilter] = useState<string>('ALL');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('ALL');
  const [customerLinkDrafts, setCustomerLinkDrafts] = useState<Record<string, CustomerLinkDraft>>({});
  const [editingPreorder, setEditingPreorder] = useState<TetPreorder | null>(null);
  const [addDishSelectKey, setAddDishSelectKey] = useState<string>('');

  // Kitchen summary filter
  const [kitchenDateFilter, setKitchenDateFilter] = useState<string>('ALL');

  // Menu filter, dynamic categories & modal
  const [menuSearch, setMenuSearch] = useState<string>('');
  const [menuCatFilter, setMenuCatFilter] = useState<string>('ALL');
  const [editingDish, setEditingDish] = useState<TetMenuItem | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState<boolean>(false);
  const [uploadingDishId, setUploadingDishId] = useState<string>('');
  const [isUploadingLogo, setIsUploadingLogo] = useState<boolean>(false);
  const [optimizeProgress, setOptimizeProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [adminThumbFallback, setAdminThumbFallback] = useState<Record<string, boolean>>({});
  const [adminImgFailed, setAdminImgFailed] = useState<Record<string, boolean>>({});
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [renamingCategoryIdx, setRenamingCategoryIdx] = useState<number | null>(null);
  const [renamingCategoryValue, setRenamingCategoryValue] = useState<string>('');

  // POS Receipt preview after 1-click push
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);

  // Dedicated static multi-page URL (`/dat-tet/`) so Messenger/Zalo link previews show Tết 2027 branding & logo
  const publicLink = useMemo(() => {
    if (typeof window === 'undefined') return 'dat-tet/';
    const origin = window.location.origin;
    let pathname = window.location.pathname || '/';
    pathname = pathname.replace(/\/index\.html$/i, '/');
    if (!pathname.endsWith('/')) pathname += '/';
    return `${origin}${pathname}dat-tet/`;
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 3500);
  };

  const handleCopy = async (text: string, id: string) => {
    const ok = await copyTextReliable(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(prev => (prev === id ? '' : prev)), 2500);
    } else {
      alert('Không copy được tự động, vui lòng copy thủ công.');
    }
  };

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const data = await fetchAdminTetData();
      setConfig(data.config);
      setMenuItems(data.items);
      setPreorders(data.preorders);
      setTablesMissing(data.tablesMissing);
      setCloudItemCount(data.cloudItemCount);
      if (data.error) {
        showToast(data.error);
      }
    } catch (err: any) {
      showToast(err?.message || 'Lỗi tải dữ liệu Tết');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    loadAll();
    const unsub = subscribeToTetPreordersRealtime(async () => {
      if (!mounted) return;
      const { preorders: latestOrders, error } = await fetchAdminTetPreordersOnly();
      if (mounted && !error) {
        setPreorders(latestOrders);
      }
    }, 'admin-page');
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  // =========================================================================
  // ORDER METRICS & HANDLERS
  // =========================================================================
  const orderStats = useMemo(() => {
    const active = preorders.filter(o => o.status !== 'cancelled');
    const uniquePhones = new Set(
      active.map(o => {
        const digits = normalizeVietnamesePhone(o.customerPhone || '').replace(/\D/g, '');
        return digits.length >= 8 ? digits : o.customerName.trim().toLowerCase();
      })
    );
    return {
      totalCount: active.length,
      uniqueCustomerCount: uniquePhones.size,
      newCount: preorders.filter(o => o.status === 'new').length,
      totalRevenue: active.reduce((s, o) => s + (o.subtotal || 0), 0),
    };
  }, [preorders]);

  const dailyCustomerStats = useMemo(
    () => aggregateDailyCustomerSummary(preorders, config.deliveryDates),
    [preorders, config.deliveryDates]
  );

  const effectiveCategories = useMemo(() => {
    const base =
      Array.isArray(config.categories) && config.categories.length > 0
        ? config.categories
        : [...TET_CATEGORIES];
    const extras = new Set(menuItems.map(m => m.category).filter(Boolean));
    const list = [...base];
    for (const ex of extras) {
      if (!list.includes(ex)) list.push(ex);
    }
    return list;
  }, [config.categories, menuItems]);

  const needsDescriptionOrPriceCleanup = useMemo(
    () =>
      menuItems.some(
        m =>
          Boolean(m.description && m.description.trim()) ||
          (m.stt === 11 && (m.preorderPrice !== 160000 || m.tetPrice !== 170000)) ||
          (m.stt === 40 && removeVietnameseTones(m.name.toLowerCase()).includes('luon ngong')) ||
          (m.stt === 42 && m.unit.trim().toLowerCase() === 'kg') ||
          (m.stt === 44 && m.name.toLowerCase().includes('(4 vị:'))
      ),
    [menuItems]
  );

  const resolveOrderLinkDraft = (ord: TetPreorder) => {
    const match = resolveTetPreorderCustomer(ord, customers);
    const override = customerLinkDrafts[ord.id];
    let mode: 'existing' | 'new' = override?.mode ?? (match.autoMatchedCustomer ? 'existing' : 'new');
    let selectedCustomer: Customer | null = null;
    if (mode === 'existing') {
      const targetId = override?.customerId || match.autoMatchedCustomer?.id;
      selectedCustomer = (targetId ? customers.find(c => c.id === targetId) : null) || null;
      if (!selectedCustomer) mode = 'new';
    }
    const diffs = analyzeCustomerFieldDiffs(ord, selectedCustomer);
    const addPhone2 = override?.addPhone2 ?? diffs.hasNewPhone;
    const addAddr2 = override?.addAddr2 ?? diffs.hasNewAddress;
    return {
      match,
      mode,
      selectedCustomer,
      showPicker: Boolean(override?.showPicker),
      diffs,
      addPhone2,
      addAddr2,
    };
  };

  const setOrderDraft = (orderId: string, updater: (prev: CustomerLinkDraft) => CustomerLinkDraft) => {
    setCustomerLinkDrafts(prev => {
      const ord = preorders.find(o => o.id === orderId);
      const current = prev[orderId] || (() => {
        if (!ord) return { mode: 'new' as const, addPhone2: false, addAddr2: false };
        const m = resolveTetPreorderCustomer(ord, customers);
        return {
          mode: m.autoMatchedCustomer ? ('existing' as const) : ('new' as const),
          customerId: m.autoMatchedCustomer?.id,
          addPhone2: false,
          addAddr2: false,
        };
      })();
      return { ...prev, [orderId]: updater(current) };
    });
  };

  const filteredOrders = useMemo(() => {
    const q = removeVietnameseTones(orderSearch.trim().toLowerCase());
    return preorders.filter(o => {
      if (orderDateFilter !== 'ALL' && o.deliveryDateLunar !== orderDateFilter) return false;
      if (orderStatusFilter !== 'ALL' && o.status !== orderStatusFilter) return false;
      if (!q) return true;
      const hay = removeVietnameseTones(
        `${o.id} ${o.customerName} ${o.customerPhone} ${o.customerAddress} ${o.items
          .map(i => i.name)
          .join(' ')}`.toLowerCase()
      );
      return hay.includes(q);
    });
  }, [preorders, orderDateFilter, orderStatusFilter, orderSearch]);

  const handleUpdateOrderStatus = async (
    order: TetPreorder,
    status: TetPreorderStatus,
    depositPaid?: boolean
  ) => {
    const patch: Partial<TetPreorder> = { status };
    if (depositPaid !== undefined) patch.depositPaid = depositPaid;

    setPreorders(prev =>
      prev.map(o => (o.id === order.id ? { ...o, ...patch } : o))
    );
    const res = await updateTetPreorderInCloud(order.id, patch);
    if (!res.success) {
      showToast(`Lỗi cập nhật đơn ${order.id}: ${res.error || 'Chưa chạy SQL'}`);
    } else {
      showToast(`Đã cập nhật trạng thái đơn #${order.id}`);
    }
  };

  const handlePushToPosAndPrint = async (preorder: TetPreorder) => {
    if (
      preorder.linkedPosOrderId &&
      !window.confirm(
        `Đơn Tết #${preorder.id} đã được đẩy sang POS trước đó (Mã #${preorder.linkedPosOrderId}). Bạn vẫn muốn tạo thêm 1 hóa đơn mới trên POS?`
      )
    ) {
      return;
    }

    const linkState = resolveOrderLinkDraft(preorder);
    const normPhone = normalizeVietnamesePhone(preorder.customerPhone || '');
    let targetCustomer = linkState.selectedCustomer;

    if (!targetCustomer) {
      // If possible name duplicates exist and owner hasn't switched to existing, gently confirm to prevent Sentinel warning
      if (linkState.match.matchType === 'possible_name' && linkState.match.nameMatches.length > 0) {
        const suggested = linkState.match.nameMatches[0];
        const useExisting = window.confirm(
          `Hệ thống thấy khách "${suggested.name}" (${suggested.phone || 'chưa có SĐT'}) trùng tên với "${preorder.customerName}".\n\n- Bấm OK để GẮN vào khách "${suggested.name}" (tránh tạo khách trùng).\n- Bấm Cancel để tạo khách mới hoàn toàn.`
        );
        if (useExisting) {
          targetCustomer = suggested;
        }
      }
    }

    if (targetCustomer) {
      if (linkState.addPhone2 && linkState.diffs.hasNewPhone && preorder.customerPhone) {
        addCustomerSecondaryPhone(targetCustomer.id, preorder.customerPhone);
      }
      if (linkState.addAddr2 && linkState.diffs.hasNewAddress && preorder.customerAddress) {
        addCustomerExtraAddress(targetCustomer.id, preorder.customerAddress);
      }
    } else {
      const isPickup = isPickupDeliveryMethod(preorder.deliveryMethod);
      targetCustomer = addCustomer({
        name: preorder.customerName || 'Khách đặt Tết',
        phone: normPhone || preorder.customerPhone || '',
        address: isPickup ? '' : preorder.customerAddress || '',
      });
    }

    const posPayload = convertTetPreorderToPosOrderPayload(
      preorder,
      targetCustomer.id,
      targetCustomer
    );
    const createdPosOrder = createOrder(posPayload);

    setPreorders(prev =>
      prev.map(o =>
        o.id === preorder.id
          ? {
              ...o,
              status: 'pushed_to_pos',
              linkedPosOrderId: createdPosOrder.id,
              linkedCustomerId: targetCustomer!.id,
            }
          : o
      )
    );
    const updRes = await updateTetPreorderInCloud(preorder.id, {
      status: 'pushed_to_pos',
      linkedPosOrderId: createdPosOrder.id,
      linkedCustomerId: targetCustomer.id,
    });

    setReceiptOrder(createdPosOrder);
    if (!updRes.success) {
      showToast(
        `Đã đẩy đơn POS #${createdPosOrder.id} nhưng chưa đồng bộ trạng thái Tết lên Cloud: ${updRes.error}`
      );
    } else {
      showToast(
        `Đã gắn khách "${targetCustomer.name}" & đẩy đơn Tết #${preorder.id} sang POS (#${createdPosOrder.id})!`
      );
    }
  };

  const handleSaveEditedPreorder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPreorder) return;
    if (!editingPreorder.customerName.trim() || !editingPreorder.customerPhone.trim()) {
      alert('Vui lòng nhập đầy đủ Tên khách và SĐT.');
      return;
    }
    if (!editingPreorder.items || editingPreorder.items.length === 0) {
      alert('Đơn phải có ít nhất 1 món.');
      return;
    }

    const method: TetDeliveryMethod = editingPreorder.deliveryMethod || 'delivery';
    const isPickup = isPickupDeliveryMethod(method);
    const chosenDate =
      config.deliveryDates.find(d => d.lunar === editingPreorder.deliveryDateLunar) ||
      config.deliveryDates[0];

    const cleanItems: TetPreorderItem[] = editingPreorder.items
      .filter(it => (Number(it.qty) || 0) > 0)
      .map(it => {
        const cleanQty = Math.round((Number(it.qty) || 0) * 1000) / 1000;
        const unitPrice = Math.max(0, Math.round(Number(it.unitPrice) || 0));
        return {
          ...it,
          qty: cleanQty,
          unitPrice,
          lineTotal: Math.round(cleanQty * unitPrice),
        };
      });

    if (cleanItems.length === 0) {
      alert('Đơn phải có ít nhất 1 món với số lượng > 0.');
      return;
    }

    const newSubtotal = cleanItems.reduce((s, it) => s + it.lineTotal, 0);
    const patch: Partial<TetPreorder> = {
      customerName: editingPreorder.customerName.trim(),
      customerPhone: editingPreorder.customerPhone.trim(),
      deliveryMethod: method,
      customerAddress: isPickup
        ? getDeliveryMethodLabel(method)
        : editingPreorder.customerAddress.trim(),
      deliveryDateLunar: editingPreorder.deliveryDateLunar,
      deliveryDateSolar: chosenDate?.solar || editingPreorder.deliveryDateSolar,
      deliveryTimeSlot: isPickup
        ? 'Thống nhất giờ với shop'
        : editingPreorder.deliveryTimeSlot,
      items: cleanItems,
      subtotal: newSubtotal,
      note: editingPreorder.note.trim(),
    };

    setIsSaving(true);
    const res = await updateTetPreorderInCloud(editingPreorder.id, patch);
    setIsSaving(false);

    if (!res.success) {
      showToast(`Chưa lưu được chỉnh sửa đơn #${editingPreorder.id}: ${res.error}`);
      return;
    }

    setPreorders(prev =>
      prev.map(o =>
        o.id === editingPreorder.id
          ? { ...o, ...patch, updatedAt: new Date().toISOString() }
          : o
      )
    );
    setEditingPreorder(null);
    showToast(`Đã cập nhật Bill Tết #${editingPreorder.id}!`);
  };

  const handleDownloadOrderBillPng = async (ord: TetPreorder) => {
    const res = await renderTetBillK80Image(ord, config);
    if (!res.dataUrl) {
      showToast('Không tạo được ảnh Bill K80.');
      return;
    }
    downloadTetBillImage(res.dataUrl, res.filename);
    showToast(`Đã tải ảnh Bill #${ord.id} (${res.filename})`);
  };

  const handleDeleteOrder = async (order: TetPreorder) => {
    if (!window.confirm(`Xóa vĩnh viễn đơn đặt Tết #${order.id} của "${order.customerName}"?`)) {
      return;
    }
    const prevOrders = preorders;
    setPreorders(prev => prev.filter(o => o.id !== order.id));
    const res = await deleteTetPreorderFromCloud(order.id);
    if (!res.success) {
      setPreorders(prevOrders);
      showToast(`Không xóa được đơn #${order.id} trên Cloud: ${res.error}`);
      return;
    }
    showToast(`Đã xóa đơn #${order.id}`);
  };

  const handleExportOrdersExcel = () => {
    const rows = filteredOrders.map(o => ({
      'Mã Đơn Tết': o.id,
      'Ngày Đặt': new Date(o.createdAt).toLocaleString('vi-VN'),
      'Khách Hàng': o.customerName,
      'SĐT': o.customerPhone,
      'Hình Thức Nhận': getDeliveryMethodLabel(o.deliveryMethod),
      'Địa Chỉ': o.customerAddress,
      'Ngày Giao (Âm)': o.deliveryDateLunar,
      'Ngày Giao (Dương)': o.deliveryDateSolar,
      'Khung Giờ': o.deliveryTimeSlot,
      'Danh Sách Món': o.items
        .map(
          it =>
            `${it.name}${it.variantLabel ? ` (${it.variantLabel})` : ''} x${formatDisplayQty(it.qty)}`
        )
        .join('; '),
      'Tổng Tiền Hàng': o.subtotal,
      'Trạng Thái': STATUS_META[o.status]?.label || o.status,
      'Mã POS Liên Kết': o.linkedPosOrderId || '',
      'Ghi Chú': o.note || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'DonDatTet2027');
    XLSX.writeFile(wb, `DonDatTet_2027_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // =========================================================================
  // KITCHEN SUMMARY & EXPORT
  // =========================================================================
  const kitchenRows = useMemo(
    () => aggregateKitchenSummaryByDate(preorders, kitchenDateFilter),
    [preorders, kitchenDateFilter]
  );

  const handleExportKitchenExcel = () => {
    const itemRows = kitchenRows.map(r => ({
      STT: r.stt,
      'Tên Món': r.variantLabel ? `${r.name} (${r.variantLabel})` : r.name,
      'Quy Cách': r.unit,
      'Tổng Số Lượng': r.totalQty,
      'Số Đơn Đặt': r.orderCount,
      'Chi Tiết Theo Ngày Âm': Object.entries(r.byDate)
        .map(([d, q]) => `${d}: ${formatDisplayQty(q)}`)
        .join(' | '),
    }));
    const dailyRows = dailyCustomerStats.map(d => ({
      'Ngày Âm': d.lunar,
      'Ngày Dương': d.solar,
      Thứ: d.weekday,
      'Số Khách Đặt': d.uniqueCustomerCount,
      'Tổng Số Đơn': d.orderCount,
      'Giao Tận Nơi': d.deliveryCount,
      'Tự Qua Lấy': d.pickupCount,
      'Tổng SL Món': d.totalItemQty,
      'Doanh Thu Dự Kiến': d.totalRevenue,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dailyRows), 'ThongKeTheoNgay');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(itemRows), 'LichBepTet');
    XLSX.writeFile(
      wb,
      `TongHopBepTet_${kitchenDateFilter === 'ALL' ? 'TatCa' : kitchenDateFilter}.xlsx`
    );
  };

  // =========================================================================
  // MENU & CONFIG MANAGEMENT
  // =========================================================================
  const filteredMenuItems = useMemo(() => {
    const q = removeVietnameseTones(menuSearch.trim().toLowerCase());
    return menuItems
      .filter(m => (menuCatFilter === 'ALL' ? true : m.category === menuCatFilter))
      .filter(m => {
        if (!q) return true;
        return removeVietnameseTones(`${m.stt} ${m.name} ${m.unit}`.toLowerCase()).includes(q);
      })
      .sort((a, b) => a.stt - b.stt);
  }, [menuItems, menuCatFilter, menuSearch]);

  const handleSeedAll79Items = async () => {
    setIsSaving(true);
    const seedIdSet = new Set(INITIAL_TET_MENU_2027.map(s => s.id));
    const mergedSeed = INITIAL_TET_MENU_2027.map(seed => {
      const existing = menuItems.find(m => m.id === seed.id);
      if (!existing) return seed;
      // Replace legacy #40 Lườn ngỗng -> Salat rong biển Hàn Quốc (clear old photo so wrong image doesn't remain)
      if (seed.stt === 40 && removeVietnameseTones(existing.name.toLowerCase()).includes('luon ngong')) {
        return {
          ...seed,
          isActive: existing.isActive,
          isSoldOut: existing.isSoldOut,
          imageUrl: '',
        };
      }
      // Preserve existing uploaded photos/custom edits, while ensuring clean descriptions, #11 price, #42 Set 1kg & #44 short name
      return {
        ...seed,
        ...existing,
        description: '',
        unit:
          seed.stt === 42 && existing.unit.trim().toLowerCase() === 'kg'
            ? seed.unit
            : existing.unit,
        name:
          seed.stt === 44 && existing.name.toLowerCase().includes('(4 vị:')
            ? seed.name
            : existing.name,
        preorderPrice: seed.stt === 11 && existing.preorderPrice === 150000 ? 160000 : existing.preorderPrice,
        tetPrice: seed.stt === 11 && existing.tetPrice === 160000 ? 170000 : existing.tetPrice,
      };
    });
    const customDishes = menuItems
      .filter(m => !seedIdSet.has(m.id))
      .map(m => ({ ...m, description: '' }));
    const mergedItems = [...mergedSeed, ...customDishes];
    const res = await seedTetMenuToCloud(mergedItems, config);
    setIsSaving(false);
    if (!res.success) {
      showToast(`Không nạp được lên Cloud: ${res.error || 'Hãy chạy SQL tạo bảng Tết trước'}`);
      return;
    }
    setMenuItems(mergedItems);
    setCloudItemCount(res.count);
    showToast(`Đã đồng bộ đủ ${res.count} món Tết 2027 sạch mô tả lên Cloud!`);
  };

  const handleQuickDishImageUpload = async (
    dish: TetMenuItem,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingDishId(dish.id);
    try {
      const res = await uploadTetDishImage(file, dish.id);
      if (!res.success || !res.url) {
        showToast(res.error || 'Không tải được ảnh lên Supabase Storage');
        return;
      }
      const updated: TetMenuItem = {
        ...dish,
        imageUrl: res.url,
        updatedAt: new Date().toISOString(),
      };
      setMenuItems(prev => prev.map(m => (m.id === dish.id ? updated : m)));
      const saveRes = await upsertTetMenuItemToCloud(updated);
      if (!saveRes.success) {
        showToast(`Đã upload ảnh nhưng chưa lưu được vào Cloud: ${saveRes.error}`);
      } else {
        showToast(`Đã cập nhật ảnh mới cho #${dish.stt} ${dish.name}!`);
      }
    } catch (err: any) {
      showToast(err?.message || 'Lỗi tải ảnh món');
    } finally {
      setUploadingDishId('');
    }
  };

  const handleAddCategory = async () => {
    const clean = newCategoryName.trim();
    if (!clean) return;
    if (effectiveCategories.some(c => c.toLowerCase() === clean.toLowerCase())) {
      showToast(`Danh mục "${clean}" đã tồn tại!`);
      return;
    }
    const nextCats = [...effectiveCategories, clean];
    setNewCategoryName('');
    await handleSaveConfig({ ...config, categories: nextCats }, true);
    showToast(`Đã thêm danh mục "${clean}"!`);
  };

  const handleRenameCategory = async (idx: number) => {
    const oldName = effectiveCategories[idx];
    const nextName = renamingCategoryValue.trim();
    setRenamingCategoryIdx(null);
    if (!oldName || !nextName || oldName === nextName) return;
    if (effectiveCategories.some((c, i) => i !== idx && c.toLowerCase() === nextName.toLowerCase())) {
      showToast(`Danh mục "${nextName}" đã tồn tại!`);
      return;
    }
    const nextCats = effectiveCategories.map((c, i) => (i === idx ? nextName : c));
    const affectedDishes = menuItems
      .filter(m => m.category === oldName)
      .map(m => ({ ...m, category: nextName, updatedAt: new Date().toISOString() }));
    setMenuItems(prev => prev.map(m => (m.category === oldName ? { ...m, category: nextName } : m)));
    if (affectedDishes.length > 0 && cloudItemCount > 0) {
      await Promise.all(affectedDishes.map(d => upsertTetMenuItemToCloud(d)));
    }
    await handleSaveConfig({ ...config, categories: nextCats }, true);
    showToast(`Đã đổi tên danh mục "${oldName}" -> "${nextName}"!`);
  };

  const handleMoveCategory = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= effectiveCategories.length) return;
    const nextCats = [...effectiveCategories];
    [nextCats[idx], nextCats[target]] = [nextCats[target], nextCats[idx]];
    await handleSaveConfig({ ...config, categories: nextCats }, true);
  };

  const handleDeleteCategory = async (idx: number) => {
    if (effectiveCategories.length <= 1) {
      showToast('Phải giữ lại ít nhất 1 danh mục hàng hóa!');
      return;
    }
    const catName = effectiveCategories[idx];
    const remaining = effectiveCategories.filter((_, i) => i !== idx);
    const fallbackCat = remaining[0];
    const countInCat = menuItems.filter(m => m.category === catName).length;
    if (
      countInCat > 0 &&
      !window.confirm(
        `Danh mục "${catName}" đang có ${countInCat} món. Nếu xóa, các món này sẽ chuyển sang "${fallbackCat}". Tiếp tục?`
      )
    ) {
      return;
    }
    if (countInCat > 0) {
      const movedDishes = menuItems
        .filter(m => m.category === catName)
        .map(m => ({ ...m, category: fallbackCat, updatedAt: new Date().toISOString() }));
      setMenuItems(prev =>
        prev.map(m => (m.category === catName ? { ...m, category: fallbackCat } : m))
      );
      if (cloudItemCount > 0) {
        await Promise.all(movedDishes.map(d => upsertTetMenuItemToCloud(d)));
      }
    }
    if (menuCatFilter === catName) setMenuCatFilter('ALL');
    await handleSaveConfig({ ...config, categories: remaining }, true);
    showToast(`Đã xóa danh mục "${catName}"!`);
  };

  const handleSaveConfig = async (nextCfg: TetStoreConfig, quiet = false) => {
    setConfig(nextCfg);
    setIsSaving(true);
    const res = await saveTetConfigToCloud(nextCfg);
    setIsSaving(false);
    if (!res.success) {
      showToast(`Chưa lưu được cấu hình lên Cloud: ${res.error}`);
    } else if (!quiet) {
      showToast('Đã lưu cài đặt Menu Tết lên Cloud!');
    }
  };

  const handleQuickToggleDish = async (
    dish: TetMenuItem,
    patch: Partial<TetMenuItem>
  ) => {
    const updated: TetMenuItem = {
      ...dish,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    setMenuItems(prev => prev.map(m => (m.id === dish.id ? updated : m)));
    const res = await upsertTetMenuItemToCloud(updated);
    if (!res.success) {
      showToast(`Chưa lưu được thay đổi món lên Cloud: ${res.error}`);
    }
  };

  const handleSaveEditingDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDish) return;
    if (!editingDish.name.trim()) {
      alert('Tên món không được để trống');
      return;
    }

    const updated: TetMenuItem = {
      ...editingDish,
      name: editingDish.name.trim(),
      updatedAt: new Date().toISOString(),
    };

    setIsSaving(true);
    const res = await upsertTetMenuItemToCloud(updated);
    setIsSaving(false);

    setMenuItems(prev => {
      const exists = prev.some(m => m.id === updated.id);
      return exists ? prev.map(m => (m.id === updated.id ? updated : m)) : [...prev, updated];
    });
    setEditingDish(null);

    if (!res.success) {
      showToast(`Đã cập nhật tạm nhưng chưa đẩy được lên Cloud: ${res.error}`);
    } else {
      showToast(`Đã lưu món #${updated.stt} ${updated.name}!`);
    }
  };

  const handleDeleteDish = async (dish: TetMenuItem) => {
    if (!window.confirm(`Xóa món "#${dish.stt} ${dish.name}" khỏi Menu Tết?`)) return;
    const prevItems = menuItems;
    setMenuItems(prev => prev.filter(m => m.id !== dish.id));
    const res = await deleteTetMenuItemFromCloud(dish.id);
    if (!res.success) {
      setMenuItems(prevItems);
      showToast(`Không xóa được món ${dish.name}: ${res.error}`);
      return;
    }
    showToast(`Đã xóa món ${dish.name}`);
  };

  const handleOpenNewDishModal = () => {
    const maxStt = menuItems.reduce((m, it) => Math.max(m, it.stt || 0), 0);
    setEditingDish({
      id: `TET_${Date.now()}`,
      stt: maxStt + 1,
      name: '',
      category: effectiveCategories[0] || TET_CATEGORIES[0],
      unit: 'Hộp',
      preorderPrice: 100000,
      tetPrice: 110000,
      description: '',
      imageUrl: '',
      emoji: '🧧',
      variants: [],
      isActive: true,
      isSoldOut: false,
    });
  };

  const handleDishImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingDish) return;
    setIsUploadingImage(true);
    try {
      const res = await uploadTetDishImage(file, editingDish.id);
      if (!res.success || !res.url) {
        showToast(res.error || 'Không upload được ảnh lên Supabase Storage!');
        return;
      }
      setEditingDish(prev => (prev ? { ...prev, imageUrl: res.url! } : null));
      showToast('Đã nén & tải ảnh lên Supabase Storage thành công!');
    } catch (err: any) {
      showToast(err?.message || 'Không tải được ảnh');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleBrandLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingLogo(true);
    try {
      const res = await uploadTetDishImage(file, 'tet_brand_logo', { generateThumb: false });
      if (!res.success || !res.url) {
        showToast(res.error || 'Không upload được Logo Tết lên Supabase Storage!');
        return;
      }
      const nextCfg = { ...config, logoUrl: res.url };
      await handleSaveConfig(nextCfg);
      showToast('Đã cập nhật Logo Tết mới cho trang khách!');
    } catch (err: any) {
      showToast(err?.message || 'Không tải được Logo Tết');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const legacyImageCount = useMemo(
    () => menuItems.filter(m => isLegacyNonWebpTetStorageImage(m.imageUrl)).length,
    [menuItems]
  );

  const handleOptimizeLegacyImages = async () => {
    if (legacyImageCount === 0 || optimizeProgress) return;
    if (
      !window.confirm(
        `Chuyển đổi ${legacyImageCount} ảnh cũ (.jpg) sang WebP siêu nhẹ + tạo thêm bản thumbnail 240px cho danh sách?\n\nẢnh gốc trên web được giữ nguyên chất lượng xem to và tự xóa file .jpg cũ sau khi lưu xong.`
      )
    ) {
      return;
    }
    setOptimizeProgress({ current: 0, total: legacyImageCount });
    const res = await reoptimizeLegacyTetDishImages(menuItems, ({ current, total }) => {
      setOptimizeProgress({ current, total });
    });
    setMenuItems(res.updatedItems);
    setAdminThumbFallback({});
    setAdminImgFailed({});
    setOptimizeProgress(null);
    const savedMb = (res.savedKB / 1024).toFixed(2);
    showToast(
      `Đã tối ưu ${res.processed}/${legacyImageCount} ảnh sang WebP + Thumbnail (giảm ~${savedMb} MB${
        res.failed > 0 ? `, lỗi ${res.failed}` : ''
      })!`
    );
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Top Action Header */}
      <div className="bg-gradient-to-r from-red-800 via-red-700 to-amber-700 rounded-2xl p-4 sm:p-5 text-white shadow-md flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Gift className="w-5 h-5 text-amber-300" />
            <h1 className="text-lg sm:text-xl font-black">Đặt Đồ Tết 2027 • Trung tâm Quản lý</h1>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/15">
              79+ món • 15 âm – 27 âm
            </span>
          </div>
          <p className="text-xs text-amber-100">
            Khách đặt qua link riêng không cần đăng nhập • Đơn đổ thẳng về đây & đẩy sang POS in K80 chỉ 1 chạm.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => handleCopy(publicLink, 'publicLink')}
            className="px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-red-950 font-black text-xs flex items-center gap-1.5 shadow-sm transition active:scale-95"
          >
            {copiedId === 'publicLink' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedId === 'publicLink' ? 'Đã copy link gửi khách!' : 'Copy link gửi khách đặt Tết'}</span>
          </button>

          <a
            href={publicLink}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs flex items-center gap-1.5 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Mở trang khách</span>
          </a>

          <button
            type="button"
            onClick={() => {
              const nextMuted = !soundSettings.muted;
              const next = saveTetSoundSettings({ muted: nextMuted });
              setSoundSettings(next);
              if (!nextMuted) {
                playTingTingSound('new', true);
                if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
                  Notification.requestPermission()
                    .then(perm => setNotifPermission(perm))
                    .catch(() => {});
                }
                showToast('Đã bật chuông báo đơn mới / sửa đơn / hủy đơn!');
              } else {
                showToast('Đã tắt âm báo chuông.');
              }
            }}
            className={`px-3 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition ${
              soundSettings.muted
                ? 'bg-slate-900/40 hover:bg-slate-900/60 text-white/80'
                : 'bg-emerald-500/90 hover:bg-emerald-500 text-white shadow-xs'
            }`}
            title="Bật/tắt âm báo khi có khách đặt, sửa hoặc hủy đơn"
          >
            {soundSettings.muted ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            <span>{soundSettings.muted ? 'Chuông: Tắt' : 'Chuông: Bật'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSoundModal(true)}
            className="px-2.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs flex items-center gap-1.5 transition"
            title="Chọn tiếng chuông riêng cho Đơn mới, Sửa đơn, Hủy đơn & chỉnh âm lượng"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Chọn chuông</span>
          </button>

          <button
            type="button"
            onClick={() => loadAll()}
            disabled={isLoading}
            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {toastMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between">
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Setup Banner when SQL tables haven't been created yet */}
      {tablesMissing && (
        <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-4 space-y-2 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-start gap-2">
              <Database className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-extrabold text-amber-950 text-sm">
                  Cần tạo bảng Tết 2027 trên Supabase (chạy SQL đúng 1 lần)
                </p>
                <p className="text-amber-800">
                  {isAdmin
                    ? 'Copy đoạn SQL nâng cấp bên cạnh -> dán vào Supabase Dashboard -> SQL Editor -> Run, sau đó bấm Làm mới và Nạp 79 món lên Cloud.'
                    : 'Nhờ Admin chạy giúp đoạn SQL kích hoạt bảng Tết trên Supabase 1 lần để đơn đặt của khách tự động lưu lên Cloud.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(TET_SCHEMA_UPGRADE_SQL, 'sql')}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold flex items-center gap-1.5 shrink-0"
            >
              {copiedId === 'sql' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedId === 'sql' ? 'Đã copy SQL!' : 'Copy SQL nâng cấp Tết'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Quick Control Strip: Price Tier & Open Toggle */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${
              activeTab === 'orders'
                ? 'bg-red-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Đơn đặt Tết ({preorders.length})</span>
            {orderStats.newCount > 0 && (
              <span className="bg-amber-400 text-red-950 px-1.5 py-0.5 rounded-full text-[10px] font-black">
                {orderStats.newCount} mới
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('kitchen')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${
              activeTab === 'kitchen'
                ? 'bg-red-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ChefHat className="w-4 h-4" />
            <span>Tổng hợp Bếp theo Ngày</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('menu')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${
              activeTab === 'menu'
                ? 'bg-red-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <UtensilsCrossed className="w-4 h-4" />
            <span>Menu 79 món & Cài đặt</span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs">
          <div className="flex items-center bg-slate-100 rounded-xl p-1 font-bold">
            <button
              type="button"
              onClick={() => handleSaveConfig({ ...config, activePriceTier: 'preorder' })}
              className={`px-2.5 py-1 rounded-lg transition ${
                config.activePriceTier === 'preorder'
                  ? 'bg-amber-500 text-white shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              Giá đặt trước
            </button>
            <button
              type="button"
              onClick={() => handleSaveConfig({ ...config, activePriceTier: 'tet' })}
              className={`px-2.5 py-1 rounded-lg transition ${
                config.activePriceTier === 'tet'
                  ? 'bg-red-600 text-white shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              Giá Tết
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleSaveConfig({ ...config, isOpen: !config.isOpen })}
            className={`px-3 py-1.5 rounded-xl border font-extrabold transition ${
              config.isOpen
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-rose-50 border-rose-300 text-rose-800'
            }`}
          >
            {config.isOpen ? 'Đang mở nhận đơn' : 'Đang tạm đóng đơn'}
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: ĐƠN ĐẶT TẾT */}
      {/* =================================================================== */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-2xs">
              <p className="text-[11px] font-bold text-slate-500">Tổng đơn Tết hiệu lực</p>
              <p className="text-2xl font-black text-slate-900 mt-0.5">{orderStats.totalCount}</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-sky-200 shadow-2xs">
              <p className="text-[11px] font-bold text-sky-700">Tổng số khách đặt</p>
              <p className="text-2xl font-black text-sky-800 mt-0.5">{orderStats.uniqueCustomerCount}</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-rose-200 shadow-2xs">
              <p className="text-[11px] font-bold text-rose-600">Đơn mới chưa chốt</p>
              <p className="text-2xl font-black text-rose-700 mt-0.5">{orderStats.newCount}</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-2xs">
              <p className="text-[11px] font-bold text-slate-500">Doanh thu tiền hàng dự kiến</p>
              <p className="text-xl font-black text-red-700 mt-0.5">{formatVND(orderStats.totalRevenue)}</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-3 border border-slate-200 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={orderSearch}
                onChange={e => setOrderSearch(e.target.value)}
                placeholder="Tìm mã đơn, tên khách, SĐT, địa chỉ, tên món..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-medium"
              />
            </div>

            <select
              value={orderDateFilter}
              onChange={e => setOrderDateFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
            >
              <option value="ALL">Tất cả ngày giao (15 – 27 âm)</option>
              {config.deliveryDates.map(d => (
                <option key={d.lunar} value={d.lunar}>
                  {d.lunar} ({d.solar.slice(0, 5)})
                </option>
              ))}
            </select>

            <select
              value={orderStatusFilter}
              onChange={e => setOrderStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
            >
              <option value="ALL">Mọi trạng thái</option>
              <option value="new">Mới đặt</option>
              <option value="confirmed">Đã chốt</option>
              <option value="deposited">Đã cọc</option>
              <option value="pushed_to_pos">Đã đẩy POS</option>
              <option value="cancelled">Đã hủy</option>
            </select>

            <button
              type="button"
              onClick={handleExportOrdersExcel}
              disabled={filteredOrders.length === 0}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất Excel</span>
            </button>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 space-y-2">
              <p className="text-3xl">🧧</p>
              <p className="text-sm font-extrabold text-slate-700">Chưa có đơn đặt Tết nào</p>
              <p className="text-xs text-slate-500">
                Bấm nút "Copy link gửi khách đặt Tết" ở trên để gửi khách lên đơn nhé!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              {filteredOrders.map(ord => {
                const st = STATUS_META[ord.status] || STATUS_META.new;
                const isPickup = isPickupDeliveryMethod(ord.deliveryMethod);
                const linkState = resolveOrderLinkDraft(ord);

                return (
                  <div
                    key={ord.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-sm text-slate-900">#{ord.id}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${st.badgeClass}`}>
                            {st.label}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
                            {isPickup ? 'Lấy' : 'Giao'} {ord.deliveryDateLunar} ({ord.deliveryDateSolar})
                          </span>
                          {isPickup && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                              {getDeliveryMethodLabel(ord.deliveryMethod)}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Đặt lúc {new Date(ord.createdAt).toLocaleString('vi-VN')} • {ord.deliveryTimeSlot}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-base font-black text-red-700">{formatVND(ord.subtotal)}</p>
                        <p className="text-[10px] font-semibold text-slate-500">Chưa gồm ship</p>
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-xl p-2.5 text-xs space-y-0.5">
                      <p className="font-bold text-slate-900">
                        {ord.customerName} • <span className="font-mono">{ord.customerPhone}</span>
                      </p>
                      <p className="text-slate-600">
                        {isPickup
                          ? `${getDeliveryMethodLabel(ord.deliveryMethod)} (giờ thống nhất riêng với shop)`
                          : ord.customerAddress}
                      </p>
                      {ord.note && <p className="text-amber-800 italic">Ghi chú: {ord.note}</p>}
                      {ord.linkedPosOrderId && (
                        <p className="text-emerald-700 font-bold">
                          Đã đẩy sang đơn POS: #{ord.linkedPosOrderId}
                        </p>
                      )}
                    </div>

                    {/* 4A Smart CRM Customer Resolution Block */}
                    {ord.status !== 'cancelled' && (
                      <div
                        className={`rounded-xl p-2.5 border text-xs space-y-2 ${
                          linkState.selectedCustomer
                            ? 'bg-emerald-50/70 border-emerald-200'
                            : linkState.match.matchType === 'possible_name'
                            ? 'bg-amber-50 border-amber-300'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {linkState.selectedCustomer ? (
                              <>
                                <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                                <span className="font-bold text-emerald-900 truncate">
                                  Gắn khách POS: {linkState.selectedCustomer.name} ({linkState.selectedCustomer.phone})
                                </span>
                              </>
                            ) : linkState.match.matchType === 'possible_name' ? (
                              <>
                                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                                <span className="font-bold text-amber-950">
                                  Trùng tên trong POS ({linkState.match.nameMatches.length} gợi ý) — Gắn khách cũ để tránh tạo trùng!
                                </span>
                              </>
                            ) : (
                              <>
                                <UserPlus className="w-4 h-4 text-slate-600 shrink-0" />
                                <span className="font-bold text-slate-700">
                                  Khách mới (tạo hồ sơ mới khi đẩy POS)
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setOrderDraft(ord.id, cur => ({
                                  ...cur,
                                  showPicker: !cur.showPicker,
                                }))
                              }
                              className="px-2 py-1 rounded-lg bg-white border border-slate-300 hover:border-amber-500 text-slate-800 font-bold text-[11px]"
                            >
                              {linkState.showPicker ? 'Đóng tìm khách' : linkState.selectedCustomer ? 'Đổi khách khác' : 'Chọn khách trong POS'}
                            </button>
                            {linkState.selectedCustomer && (
                              <button
                                type="button"
                                onClick={() =>
                                  setOrderDraft(ord.id, () => ({
                                    mode: 'new',
                                    customerId: undefined,
                                    showPicker: false,
                                    addPhone2: false,
                                    addAddr2: false,
                                  }))
                                }
                                className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:text-rose-700 text-slate-600 font-semibold text-[11px]"
                              >
                                Tách thành khách mới
                              </button>
                            )}
                          </div>
                        </div>

                        {/* One-tap suggestion pills for possible name or multi-phone matches */}
                        {!linkState.selectedCustomer && linkState.match.nameMatches.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {linkState.match.nameMatches.slice(0, 3).map(cand => (
                              <button
                                key={cand.id}
                                type="button"
                                onClick={() =>
                                  setOrderDraft(ord.id, () => ({
                                    mode: 'existing',
                                    customerId: cand.id,
                                    showPicker: false,
                                    addPhone2: true,
                                    addAddr2: !isPickup,
                                  }))
                                }
                                className="px-2 py-1 rounded-lg bg-white border border-amber-400 hover:bg-amber-100 text-amber-950 font-bold text-[11px]"
                              >
                                Gắn: {cand.name} ({cand.phone || 'chưa có SĐT'})
                              </button>
                            ))}
                          </div>
                        )}

                        {linkState.showPicker && (
                          <div className="pt-1">
                            <CustomerCombobox
                              customers={customers}
                              selectedCustomerId={linkState.selectedCustomer?.id || ''}
                              onSelectCustomer={c =>
                                setOrderDraft(ord.id, () => ({
                                  mode: 'existing',
                                  customerId: c.id,
                                  showPicker: false,
                                  addPhone2: true,
                                  addAddr2: !isPickup,
                                }))
                              }
                            />
                          </div>
                        )}

                        {linkState.selectedCustomer &&
                          (linkState.diffs.hasNewPhone || linkState.diffs.hasNewAddress) && (
                            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-slate-700">
                              {linkState.diffs.hasNewPhone && (
                                <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                                  <input
                                    type="checkbox"
                                    checked={linkState.addPhone2}
                                    onChange={e =>
                                      setOrderDraft(ord.id, cur => ({
                                        ...cur,
                                        addPhone2: e.target.checked,
                                      }))
                                    }
                                    className="accent-emerald-600"
                                  />
                                  <span>Lưu thêm {ord.customerPhone} vào SĐT phụ</span>
                                </label>
                              )}
                              {linkState.diffs.hasNewAddress && (
                                <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                                  <input
                                    type="checkbox"
                                    checked={linkState.addAddr2}
                                    onChange={e =>
                                      setOrderDraft(ord.id, cur => ({
                                        ...cur,
                                        addAddr2: e.target.checked,
                                      }))
                                    }
                                    className="accent-emerald-600"
                                  />
                                  <span>Lưu thêm Đ/c mới vào hồ sơ khách</span>
                                </label>
                              )}
                            </div>
                          )}
                      </div>
                    )}

                    <div className="divide-y divide-dashed divide-slate-200 text-xs max-h-40 overflow-y-auto">
                      {ord.items.map((it, idx) => (
                        <div key={idx} className="py-1.5 flex justify-between gap-2">
                          <div>
                            <span className="font-bold text-slate-800">{it.name}</span>
                            {it.variantLabel && (
                              <span className="ml-1 text-[10px] bg-amber-100 text-amber-800 px-1 rounded font-bold">
                                {it.variantLabel}
                              </span>
                            )}
                            <span className="text-slate-500 ml-1">
                              × {formatDisplayQty(it.qty)} ({it.unit})
                            </span>
                            {it.note && <p className="text-[10px] text-amber-700 italic">↳ {it.note}</p>}
                          </div>
                          <span className="font-bold text-slate-900 shrink-0">
                            {formatVND(it.lineTotal)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ord.status === 'new' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderStatus(ord, 'confirmed')}
                            className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 font-bold flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Xác nhận</span>
                          </button>
                        )}
                        {ord.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => {
                              setAddDishSelectKey('');
                              setEditingPreorder(JSON.parse(JSON.stringify(ord)));
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold flex items-center gap-1"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>Sửa đơn</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownloadOrderBillPng(ord)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center gap-1"
                          title="Tải ảnh Bill K80"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Ảnh Bill</span>
                        </button>
                        {ord.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderStatus(ord, 'cancelled')}
                            className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 font-bold flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Hủy</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteOrder(ord)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="Xóa đơn"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {ord.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => handlePushToPosAndPrint(ord)}
                          className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-red-600 hover:from-amber-600 hover:to-red-700 text-white font-extrabold flex items-center gap-1.5 shadow-xs active:scale-95"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Đẩy sang POS & In Bill K80</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: TỔNG HỢP BẾP & KHÁCH ĐẶT THEO NGÀY */}
      {/* =================================================================== */}
      {activeTab === 'kitchen' && (
        <div className="space-y-4">
          {/* Daily Customer & Order Summary Grid (15 am - 27 am) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-red-700" />
                <div>
                  <h2 className="font-black text-sm sm:text-base text-slate-900">
                    Thống kê Số Khách & Đơn đặt theo từng Ngày Âm (15 âm – 27 âm)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Bấm trực tiếp vào ngày bất kỳ để lọc bảng chuẩn bị món cho ngày đó.
                  </p>
                </div>
              </div>
              {kitchenDateFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setKitchenDateFilter('ALL')}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-extrabold text-slate-800"
                >
                  Xem tất cả ngày
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 xl:grid-cols-7 gap-2">
              {dailyCustomerStats.map(d => {
                const isSelected = kitchenDateFilter === d.lunar;
                return (
                  <button
                    key={d.lunar}
                    type="button"
                    onClick={() => setKitchenDateFilter(isSelected ? 'ALL' : d.lunar)}
                    className={`p-2.5 rounded-xl border text-left transition space-y-1 ${
                      isSelected
                        ? 'bg-red-700 border-red-700 text-white shadow-sm'
                        : d.orderCount > 0
                        ? 'bg-amber-50/70 border-amber-300 hover:border-red-400 text-slate-900'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-black text-xs">{d.lunar}</span>
                      <span className={`text-[10px] ${isSelected ? 'text-amber-100' : 'text-slate-500'}`}>
                        {d.solar.slice(0, 5)}
                      </span>
                    </div>
                    <div className="text-sm font-black">
                      {d.uniqueCustomerCount} khách{' '}
                      <span className={`text-[11px] font-bold ${isSelected ? 'text-amber-200' : 'text-slate-600'}`}>
                        ({d.orderCount} đơn)
                      </span>
                    </div>
                    {d.orderCount > 0 && (
                      <div className={`text-[10px] font-semibold leading-tight ${isSelected ? 'text-amber-100' : 'text-slate-600'}`}>
                        {d.deliveryCount > 0 && <span>{d.deliveryCount} giao </span>}
                        {d.pickupCount > 0 && <span>• {d.pickupCount} lấy</span>}
                        <p className="font-extrabold mt-0.5">{formatVND(d.totalRevenue)}</p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-black text-base text-slate-900">
                  Bảng Tổng hợp Số lượng Từng Mặt Hàng cần Chuẩn bị (Bếp)
                </h2>
                <p className="text-xs text-slate-500">
                  Tự động cộng dồn tổng số lượng (bao gồm cả kg lẻ như 0.5kg) từ tất cả đơn hợp lệ.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={kitchenDateFilter}
                  onChange={e => setKitchenDateFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                >
                  <option value="ALL">Tất cả các ngày (15 – 27 âm)</option>
                  {config.deliveryDates.map(d => (
                    <option key={d.lunar} value={d.lunar}>
                      {d.lunar} ({d.solar})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleExportKitchenExcel}
                  disabled={kitchenRows.length === 0 && dailyCustomerStats.every(d => d.orderCount === 0)}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Xuất Excel Bếp</span>
                </button>
              </div>
            </div>

            {kitchenRows.length === 0 ? (
              <div className="py-10 text-center text-slate-500 text-sm font-semibold">
                Chưa có món nào cần chuẩn bị trong ngày đã chọn.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-y border-slate-200 text-slate-600 font-extrabold uppercase">
                      <th className="py-2.5 px-3">STT</th>
                      <th className="py-2.5 px-3">Món ăn</th>
                      <th className="py-2.5 px-3">Quy cách</th>
                      <th className="py-2.5 px-3 text-center">Tổng SL</th>
                      <th className="py-2.5 px-3 text-center">Số đơn</th>
                      <th className="py-2.5 px-3">Phân bổ theo ngày trả hàng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {kitchenRows.map(row => (
                      <tr key={row.key} className="hover:bg-amber-50/40">
                        <td className="py-2.5 px-3 font-bold text-slate-500">#{row.stt}</td>
                        <td className="py-2.5 px-3 font-extrabold text-slate-900">
                          {row.name}
                          {row.variantLabel && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                              {row.variantLabel}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{row.unit}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 font-black text-sm">
                            {formatDisplayQty(row.totalQty)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-700">
                          {row.orderCount}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(row.byDate).map(([lunar, q]) => (
                              <span
                                key={lunar}
                                className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold"
                              >
                                {lunar}: <b>{formatDisplayQty(q)}</b>
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: QUẢN LÝ MENU 79 MÓN & CÀI ĐẶT TẾT */}
      {/* =================================================================== */}
      {activeTab === 'menu' && (
        <div className="space-y-4">
          {/* Cloud Seed & Toolbar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={menuSearch}
                  onChange={e => setMenuSearch(e.target.value)}
                  placeholder="Tìm món trong Menu Tết..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-medium"
                />
              </div>
              <select
                value={menuCatFilter}
                onChange={e => setMenuCatFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
              >
                <option value="ALL">Tất cả {effectiveCategories.length} nhóm ({menuItems.length} món)</option>
                {effectiveCategories.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {legacyImageCount > 0 && (
                <button
                  type="button"
                  onClick={handleOptimizeLegacyImages}
                  disabled={Boolean(optimizeProgress) || isSaving}
                  className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${optimizeProgress ? 'animate-spin' : ''}`} />
                  <span>
                    {optimizeProgress
                      ? `Đang tối ưu ${optimizeProgress.current}/${optimizeProgress.total}...`
                      : `Tối ưu ${legacyImageCount} ảnh sang WebP`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSeedAll79Items}
                disabled={isSaving}
                className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-xs"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {cloudItemCount === 0
                    ? 'Nạp 79 món Tết lên Cloud'
                    : needsDescriptionOrPriceCleanup
                    ? 'Đồng bộ Menu (Xóa mô tả & Sửa giá Chim quay)'
                    : `Đồng bộ Menu lên Cloud (${cloudItemCount} món)`}
                </span>
              </button>
              <button
                type="button"
                onClick={handleOpenNewDishModal}
                className="px-3 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>Thêm món Tết mới</span>
              </button>
            </div>
          </div>

          <div className="bg-amber-50/70 border border-amber-200 rounded-2xl px-4 py-2.5 text-xs text-amber-950 font-semibold flex items-center gap-2">
            <Camera className="w-4 h-4 text-red-700 shrink-0" />
            <span>
              <b>Mẹo thay ảnh nhanh cho Hằng:</b> Chạm thẳng vào ô ảnh bên trái của từng món dưới đây để chọn ảnh từ điện thoại/máy tính — hệ thống tự nén nhẹ & lưu thẳng lên Cloud trong 1 chạm!
            </span>
          </div>

          {/* Dish Management Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredMenuItems.map(dish => (
              <div
                key={dish.id}
                className={`bg-white rounded-2xl border p-3 flex gap-3 shadow-2xs ${
                  !dish.isActive ? 'opacity-50 border-slate-200' : 'border-slate-200'
                }`}
              >
                {/* 5.1 Direct 1-Tap Photo Upload Thumbnail */}
                <label
                  className="w-16 h-16 rounded-xl bg-amber-50 border border-amber-200 shrink-0 overflow-hidden flex items-center justify-center relative cursor-pointer group"
                  title="Chạm để thay ảnh món này ngay lập tức"
                >
                  {dish.imageUrl && !adminImgFailed[dish.id] ? (
                    <img
                      src={
                        adminThumbFallback[dish.id]
                          ? dish.imageUrl
                          : getTetDishThumbnailUrl(dish.imageUrl)
                      }
                      alt={dish.name}
                      width={64}
                      height={64}
                      loading="lazy"
                      decoding="async"
                      onError={() => {
                        const thumbUrl = getTetDishThumbnailUrl(dish.imageUrl);
                        if (!adminThumbFallback[dish.id] && thumbUrl !== dish.imageUrl) {
                          setAdminThumbFallback(prev => ({ ...prev, [dish.id]: true }));
                        } else {
                          setAdminImgFailed(prev => ({ ...prev, [dish.id]: true }));
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-2xl">{dish.emoji || '🧧'}</span>
                  )}
                  <span className="absolute top-0.5 left-0.5 bg-slate-900/75 text-white text-[9px] font-bold px-1 rounded">
                    #{dish.stt}
                  </span>
                  <span className="absolute bottom-0.5 right-0.5 bg-red-700/90 text-white p-1 rounded-md shadow-xs group-hover:scale-110 transition">
                    {uploadingDishId === dish.id ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <Camera className="w-3 h-3" />
                    )}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingDishId === dish.id}
                    onChange={e => handleQuickDishImageUpload(dish, e)}
                    className="hidden"
                  />
                </label>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                  <div>
                    <p className="font-extrabold text-xs sm:text-sm text-slate-900 leading-snug line-clamp-2">
                      {dish.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {dish.unit} • Đặt trước: <b className="text-red-700">{formatVND(dish.preorderPrice)}</b> • Tết:{' '}
                      <b>{formatVND(dish.tetPrice)}</b>
                    </p>
                    {dish.variants && dish.variants.length > 0 && (
                      <p className="text-[10px] text-indigo-700 font-bold">
                        {dish.variants.length} phân loại ({dish.variants.map(v => v.label).join(', ')})
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-100 text-[11px]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleQuickToggleDish(dish, { isSoldOut: !dish.isSoldOut })}
                        className={`px-2 py-0.5 rounded font-bold border ${
                          dish.isSoldOut
                            ? 'bg-rose-50 border-rose-200 text-rose-700'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        }`}
                      >
                        {dish.isSoldOut ? 'Đang hết hàng' : 'Còn hàng'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickToggleDish(dish, { isActive: !dish.isActive })}
                        className="p-1 rounded bg-slate-100 text-slate-600 hover:bg-slate-200"
                        title={dish.isActive ? 'Ẩn khỏi trang khách' : 'Hiện lại trên trang khách'}
                      >
                        {dish.isActive ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingDish({ ...dish, variants: dish.variants ? [...dish.variants] : [] })}
                        className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold flex items-center gap-1"
                      >
                        <Edit2 className="w-3 h-3" />
                        <span>Sửa & Ảnh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDish(dish)}
                        className="p-1 text-slate-400 hover:text-rose-600"
                        title="Xóa món"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Dynamic Category Management */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-black text-base text-slate-900">
                  Quản lý Danh mục hàng hóa ({effectiveCategories.length} nhóm)
                </h3>
                <p className="text-xs text-slate-500">
                  Thêm, đổi tên, sắp xếp thứ tự hoặc xóa nhóm món hiển thị trên trang khách.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={e => setNewCategoryName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCategory();
                    }
                  }}
                  placeholder="Tên danh mục mới..."
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold min-w-[180px]"
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm nhóm</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              {effectiveCategories.map((cat, idx) => {
                const count = menuItems.filter(m => m.category === cat).length;
                const isRenaming = renamingCategoryIdx === idx;
                return (
                  <div
                    key={`${cat}-${idx}`}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50"
                  >
                    <div className="flex-1 min-w-0">
                      {isRenaming ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={renamingCategoryValue}
                            onChange={e => setRenamingCategoryValue(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleRenameCategory(idx);
                              }
                            }}
                            autoFocus
                            className="w-full px-2 py-1 rounded-lg border border-amber-400 bg-white font-bold"
                          />
                          <button
                            type="button"
                            onClick={() => handleRenameCategory(idx)}
                            className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                          >
                            Lưu
                          </button>
                        </div>
                      ) : (
                        <p className="font-bold text-slate-900 truncate">
                          {cat} <span className="text-slate-500 font-semibold">({count} món)</span>
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveCategory(idx, -1)}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40"
                        title="Lên"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === effectiveCategories.length - 1}
                        onClick={() => handleMoveCategory(idx, 1)}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40"
                        title="Xuống"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingCategoryIdx(idx);
                          setRenamingCategoryValue(cat);
                        }}
                        className="p-1 rounded bg-white border border-slate-200 text-amber-700"
                        title="Đổi tên danh mục"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(idx)}
                        className="p-1 rounded bg-white border border-slate-200 text-rose-600"
                        title="Xóa danh mục"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Storefront Config Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-base text-slate-900">
                Cài đặt Trang Đặt Đồ Tết & Chính sách Freeship
              </h3>
              <div className="flex items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleCopy(TET_SCHEMA_UPGRADE_SQL, 'sql')}
                    className="px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-extrabold text-xs flex items-center gap-1.5"
                  >
                    {copiedId === 'sql' ? <Check className="w-3.5 h-3.5" /> : <Database className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'sql' ? 'Đã copy SQL!' : 'Copy SQL nâng cấp Tết'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSaveConfig(config)}
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white font-extrabold text-xs flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Lưu cài đặt Tết</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="font-bold text-slate-600 block mb-1">Tiêu đề Menu Tết</label>
                <input
                  type="text"
                  value={config.campaignTitle}
                  onChange={e => setConfig(c => ({ ...c, campaignTitle: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Hotline</label>
                <input
                  type="text"
                  value={config.hotline}
                  onChange={e => setConfig(c => ({ ...c, hotline: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Link Facebook / Messenger nhận bill</label>
                <input
                  type="url"
                  value={config.facebookUrl}
                  onChange={e => setConfig(c => ({ ...c, facebookUrl: e.target.value }))}
                  placeholder="https://www.facebook.com/..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-medium"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Ngưỡng Freeship (đ)</label>
                <input
                  type="number"
                  step={100000}
                  min={0}
                  value={config.freeShipThreshold ?? 2000000}
                  onChange={e =>
                    setConfig(c => ({ ...c, freeShipThreshold: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-red-700"
                />
              </div>
              <div className="md:col-span-2">
                <label className="font-bold text-slate-600 block mb-1">Ghi chú chính sách ship (hiển thị trên bill khách)</label>
                <input
                  type="text"
                  value={config.shipPolicyNote || ''}
                  onChange={e => setConfig(c => ({ ...c, shipPolicyNote: e.target.value }))}
                  placeholder="Chưa gồm phí ship (30k 5 quận nội thành cũ & Long Biên; 40k quận khác)..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-medium"
                />
              </div>
              <div className="md:col-span-3 bg-amber-50/60 border border-amber-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-xl border-2 border-amber-400 bg-red-900 overflow-hidden shrink-0 flex items-center justify-center">
                    <img
                      src={(config.logoUrl || '').trim() || `${(import.meta as any).env?.BASE_URL || '/'}tet-logo.webp`}
                      alt="Logo Tết"
                      width={56}
                      height={56}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <label className="font-extrabold text-amber-950 block">
                      Logo Tết hiển thị trên đầu trang đặt hàng
                    </label>
                    <input
                      type="text"
                      value={config.logoUrl || ''}
                      onChange={e => setConfig(c => ({ ...c, logoUrl: e.target.value }))}
                      placeholder="Đang dùng Logo Tết 2027 mặc định (hoặc dán link / tải ảnh mới)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white text-[11px]"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="px-3 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingLogo ? 'Đang tải...' : 'Thay Logo Tết'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleBrandLogoUpload}
                      className="hidden"
                    />
                  </label>
                  {config.logoUrl && (
                    <button
                      type="button"
                      onClick={() => handleSaveConfig({ ...config, logoUrl: '' })}
                      className="px-2.5 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 font-bold"
                    >
                      Dùng mặc định
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-700">
                Bật / tắt các ngày trả hàng khách được phép chọn:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {config.deliveryDates.map((d, idx) => (
                  <button
                    key={d.lunar}
                    type="button"
                    onClick={() =>
                      setConfig(c => ({
                        ...c,
                        deliveryDates: c.deliveryDates.map((item, i) =>
                          i === idx ? { ...item, enabled: !item.enabled } : item
                        ),
                      }))
                    }
                    className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold transition ${
                      d.enabled
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                    }`}
                  >
                    {d.lunar} ({d.solar.slice(0, 5)})
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: EDIT / CREATE TET DISH */}
      {/* =================================================================== */}
      {editingDish && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setEditingDish(null)}
        >
          <form
            onSubmit={handleSaveEditingDish}
            onClick={e => e.stopPropagation()}
            className="bg-white w-full max-w-xl rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xl max-h-[90vh] overflow-y-auto text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">
                Chỉnh sửa Món Tết #{editingDish.stt}
              </h3>
              <button
                type="button"
                onClick={() => setEditingDish(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-600 block mb-1">Tên món ăn *</label>
                <input
                  type="text"
                  required
                  value={editingDish.name}
                  onChange={e => setEditingDish(d => (d ? { ...d, name: e.target.value } : null))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Quy cách đóng gói</label>
                <input
                  type="text"
                  value={editingDish.unit}
                  onChange={e => setEditingDish(d => (d ? { ...d, unit: e.target.value } : null))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-slate-600 block mb-1">Nhóm món</label>
                <select
                  value={editingDish.category}
                  onChange={e => setEditingDish(d => (d ? { ...d, category: e.target.value } : null))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  {effectiveCategories.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">STT hiển thị</label>
                <input
                  type="number"
                  value={editingDish.stt}
                  onChange={e =>
                    setEditingDish(d => (d ? { ...d, stt: Number(e.target.value) || 0 } : null))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>

              <div>
                <label className="font-bold text-slate-600 block mb-1">Giá đặt trước (đ)</label>
                <input
                  type="number"
                  step={1000}
                  value={editingDish.preorderPrice}
                  onChange={e =>
                    setEditingDish(d =>
                      d ? { ...d, preorderPrice: Number(e.target.value) || 0 } : null
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-red-700"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Giá Tết (đ)</label>
                <input
                  type="number"
                  step={1000}
                  value={editingDish.tetPrice}
                  onChange={e =>
                    setEditingDish(d =>
                      d ? { ...d, tetPrice: Number(e.target.value) || 0 } : null
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Icon (khi chưa có ảnh)</label>
                <input
                  type="text"
                  value={editingDish.emoji}
                  onChange={e => setEditingDish(d => (d ? { ...d, emoji: e.target.value } : null))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-center text-base"
                />
              </div>
            </div>

            {/* Dish Photo Upload & Preview */}
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-slate-700">Ảnh món ăn</label>
                <label className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isUploadingImage ? 'Đang tải...' : 'Chọn ảnh từ máy'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleDishImageUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <input
                type="text"
                value={editingDish.imageUrl}
                onChange={e => setEditingDish(d => (d ? { ...d, imageUrl: e.target.value } : null))}
                placeholder="Hoặc dán link ảnh (https://...)"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px]"
              />
              {editingDish.imageUrl && (
                <div className="flex items-center gap-2">
                  <img
                    src={editingDish.imageUrl}
                    alt="Preview"
                    className="w-20 h-20 rounded-lg object-cover border border-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => setEditingDish(d => (d ? { ...d, imageUrl: '' } : null))}
                    className="text-rose-600 font-bold underline"
                  >
                    Xóa ảnh
                  </button>
                </div>
              )}
            </div>

            {/* Variants Editor */}
            <div className="bg-amber-50/60 rounded-xl p-3 border border-amber-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-950">
                  Phân loại / Tùy chọn thêm (VD: 200g/300g, Thêm thịt +30K...)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setEditingDish(d => {
                      if (!d) return null;
                      const nextVar: TetMenuVariant = {
                        id: `var_${Date.now()}`,
                        label: 'Tùy chọn mới',
                        preorderPrice: d.preorderPrice,
                        tetPrice: d.tetPrice,
                      };
                      return { ...d, variants: [...(d.variants || []), nextVar] };
                    })
                  }
                  className="px-2 py-1 rounded-lg bg-amber-600 text-white font-bold flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Thêm loại</span>
                </button>
              </div>

              {(editingDish.variants || []).map((v, idx) => (
                <div key={v.id} className="grid grid-cols-12 gap-1.5 items-center">
                  <input
                    type="text"
                    value={v.label}
                    onChange={e =>
                      setEditingDish(d =>
                        d
                          ? {
                              ...d,
                              variants: d.variants?.map((item, i) =>
                                i === idx ? { ...item, label: e.target.value } : item
                              ),
                            }
                          : null
                      )
                    }
                    placeholder="Tên loại"
                    className="col-span-5 px-2 py-1.5 rounded-lg border border-amber-200 bg-white font-bold"
                  />
                  <input
                    type="number"
                    step={1000}
                    value={v.preorderPrice}
                    onChange={e =>
                      setEditingDish(d =>
                        d
                          ? {
                              ...d,
                              variants: d.variants?.map((item, i) =>
                                i === idx
                                  ? { ...item, preorderPrice: Number(e.target.value) || 0 }
                                  : item
                              ),
                            }
                          : null
                      )
                    }
                    placeholder="Giá trước"
                    className="col-span-3 px-2 py-1.5 rounded-lg border border-amber-200 bg-white font-bold"
                  />
                  <input
                    type="number"
                    step={1000}
                    value={v.tetPrice}
                    onChange={e =>
                      setEditingDish(d =>
                        d
                          ? {
                              ...d,
                              variants: d.variants?.map((item, i) =>
                                i === idx
                                  ? { ...item, tetPrice: Number(e.target.value) || 0 }
                                  : item
                              ),
                            }
                          : null
                      )
                    }
                    placeholder="Giá Tết"
                    className="col-span-3 px-2 py-1.5 rounded-lg border border-amber-200 bg-white font-bold"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEditingDish(d =>
                        d
                          ? {
                              ...d,
                              variants: d.variants?.filter((_, i) => i !== idx),
                            }
                          : null
                      )
                    }
                    className="col-span-1 text-rose-600 flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDish(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white font-extrabold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Lưu món ăn</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: OWNER EDIT TET PREORDER (2A) */}
      {/* =================================================================== */}
      {editingPreorder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setEditingPreorder(null)}
        >
          <form
            onSubmit={handleSaveEditedPreorder}
            onClick={e => e.stopPropagation()}
            className="bg-white w-full max-w-2xl rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xl max-h-[90vh] overflow-y-auto text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">
                Chỉnh sửa Bill đặt Tết #{editingPreorder.id}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPreorder(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-slate-600 block mb-1">Tên khách hàng *</label>
                <input
                  type="text"
                  required
                  value={editingPreorder.customerName}
                  onChange={e =>
                    setEditingPreorder(p => (p ? { ...p, customerName: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Số điện thoại *</label>
                <input
                  type="text"
                  required
                  value={editingPreorder.customerPhone}
                  onChange={e =>
                    setEditingPreorder(p => (p ? { ...p, customerPhone: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Hình thức nhận hàng</label>
                <select
                  value={editingPreorder.deliveryMethod || 'delivery'}
                  onChange={e => {
                    const method = e.target.value as TetDeliveryMethod;
                    setEditingPreorder(p =>
                      p
                        ? {
                            ...p,
                            deliveryMethod: method,
                            customerAddress: isPickupDeliveryMethod(method)
                              ? getDeliveryMethodLabel(method)
                              : p.customerAddress.startsWith('Tự qua lấy')
                              ? ''
                              : p.customerAddress,
                          }
                        : null
                    );
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  <option value="delivery">Giao tận nơi</option>
                  <option value="pickup_doi_can">Tự qua lấy tại Đội Cấn</option>
                  <option value="pickup_long_bien">Tự qua lấy tại Long Biên</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Ngày trả hàng (Âm lịch)</label>
                <select
                  value={editingPreorder.deliveryDateLunar}
                  onChange={e => {
                    const found = config.deliveryDates.find(d => d.lunar === e.target.value);
                    setEditingPreorder(p =>
                      p
                        ? {
                            ...p,
                            deliveryDateLunar: e.target.value,
                            deliveryDateSolar: found?.solar || p.deliveryDateSolar,
                          }
                        : null
                    );
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  {config.deliveryDates.map(d => (
                    <option key={d.lunar} value={d.lunar}>
                      {d.lunar} ({d.solar})
                    </option>
                  ))}
                </select>
              </div>
              {!isPickupDeliveryMethod(editingPreorder.deliveryMethod) && (
                <>
                  <div className="sm:col-span-2">
                    <label className="font-bold text-slate-600 block mb-1">Địa chỉ giao hàng</label>
                    <input
                      type="text"
                      value={editingPreorder.customerAddress}
                      onChange={e =>
                        setEditingPreorder(p =>
                          p ? { ...p, customerAddress: e.target.value } : null
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-medium"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">Khung giờ giao</label>
                    <select
                      value={editingPreorder.deliveryTimeSlot}
                      onChange={e =>
                        setEditingPreorder(p =>
                          p ? { ...p, deliveryTimeSlot: e.target.value } : null
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                    >
                      {config.timeSlots.map(slot => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <div className={isPickupDeliveryMethod(editingPreorder.deliveryMethod) ? 'sm:col-span-2' : ''}>
                <label className="font-bold text-slate-600 block mb-1">Ghi chú đơn</label>
                <input
                  type="text"
                  value={editingPreorder.note}
                  onChange={e =>
                    setEditingPreorder(p => (p ? { ...p, note: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-medium"
                />
              </div>
            </div>

            {/* Order Items Editor */}
            <div className="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-extrabold text-slate-800">Danh sách món (hỗ trợ nhập số kg lẻ)</p>
                <div className="flex items-center gap-1.5">
                  <select
                    value={addDishSelectKey}
                    onChange={e => setAddDishSelectKey(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white max-w-[230px] font-semibold"
                  >
                    <option value="">+ Chọn món thêm vào bill...</option>
                    {menuItems
                      .slice()
                      .sort((a, b) => a.stt - b.stt)
                      .flatMap(dish =>
                        dish.variants && dish.variants.length > 0
                          ? dish.variants.map(v => (
                              <option key={`${dish.id}::${v.id}`} value={`${dish.id}::${v.id}`}>
                                #{dish.stt} {dish.name} ({v.label})
                              </option>
                            ))
                          : [
                              <option key={dish.id} value={dish.id}>
                                #{dish.stt} {dish.name} ({dish.unit})
                              </option>,
                            ]
                      )}
                  </select>
                  <button
                    type="button"
                    disabled={!addDishSelectKey}
                    onClick={() => {
                      if (!addDishSelectKey) return;
                      const [dishId, varId] = addDishSelectKey.split('::');
                      const dish = menuItems.find(m => m.id === dishId);
                      if (!dish) return;
                      const variant = varId
                        ? dish.variants?.find(v => v.id === varId)
                        : undefined;
                      const tier = editingPreorder.priceTier || config.activePriceTier;
                      const price = getEffectiveTetItemPrice(dish, tier, variant?.id);
                      const initQty = isDecimalTetUnit(dish.unit, dish.name) ? 0.5 : 1;
                      setEditingPreorder(p => {
                        if (!p) return null;
                        const existingIdx = p.items.findIndex(
                          it => it.itemId === dish.id && (it.variantId || '') === (variant?.id || '')
                        );
                        if (existingIdx >= 0) {
                          const nextItems = p.items.map((it, idx) =>
                            idx === existingIdx
                              ? {
                                  ...it,
                                  qty: Math.round((it.qty + initQty) * 1000) / 1000,
                                  lineTotal: Math.round((it.qty + initQty) * it.unitPrice),
                                }
                              : it
                          );
                          return { ...p, items: nextItems };
                        }
                        return {
                          ...p,
                          items: [
                            ...p.items,
                            {
                              itemId: dish.id,
                              stt: dish.stt,
                              name: dish.name,
                              variantId: variant?.id,
                              variantLabel: variant?.label,
                              unit: dish.unit,
                              qty: initQty,
                              unitPrice: price,
                              lineTotal: Math.round(initQty * price),
                            },
                          ],
                        };
                      });
                      setAddDishSelectKey('');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-red-700 disabled:opacity-40 text-white font-bold"
                  >
                    Thêm
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-200 max-h-60 overflow-y-auto">
                {editingPreorder.items.map((it, idx) => (
                  <div key={`${it.itemId}_${it.variantId || idx}`} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 truncate">
                        {it.name}
                        {it.variantLabel ? ` (${it.variantLabel})` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatVND(it.unitPrice)} / {it.unit}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={it.qty}
                        onChange={e => {
                          const q = parseQuantity(e.target.value);
                          setEditingPreorder(p =>
                            p
                              ? {
                                  ...p,
                                  items: p.items.map((row, rIdx) =>
                                    rIdx === idx
                                      ? { ...row, qty: q, lineTotal: Math.round(q * row.unitPrice) }
                                      : row
                                  ),
                                }
                              : null
                          );
                        }}
                        className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white text-center font-black"
                      />
                      <span className="w-20 text-right font-black text-slate-900">
                        {formatVND(Math.round(it.qty * it.unitPrice))}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPreorder(p =>
                            p ? { ...p, items: p.items.filter((_, rIdx) => rIdx !== idx) } : null
                          )
                        }
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200 font-black text-sm">
                <span>Tổng tiền hàng sau sửa:</span>
                <span className="text-red-700 text-base">
                  {formatVND(
                    editingPreorder.items.reduce(
                      (s, it) => s + Math.round((Number(it.qty) || 0) * (Number(it.unitPrice) || 0)),
                      0
                    )
                  )}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingPreorder(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white font-extrabold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Lưu cập nhật Bill</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sound Settings & Per-Event Chime Picker Modal */}
      {showSoundModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setShowSoundModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3 bg-gradient-to-r from-red-50 to-amber-50 rounded-t-2xl">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-xl bg-red-700 text-white shrink-0">
                  <Volume2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900">
                    Cài đặt chuông báo đơn Tết
                  </h3>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Chọn tiếng chuông riêng cho từng tình huống • Tự lưu trên máy này
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSoundModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-white hover:text-slate-900 transition"
                aria-label="Đóng cài đặt chuông"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {/* Master Mute + Volume + Desktop Notification */}
              <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold text-slate-900">Âm báo chuông</p>
                    <p className="text-[11px] text-slate-500">
                      Áp dụng cho mọi màn hình POS khi đang mở
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const nextMuted = !soundSettings.muted;
                      const next = saveTetSoundSettings({ muted: nextMuted });
                      setSoundSettings(next);
                      if (!nextMuted) {
                        playSoundPreset(next.sounds.new, next.volume);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition ${
                      soundSettings.muted
                        ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                    }`}
                  >
                    {soundSettings.muted ? (
                      <>
                        <BellOff className="w-3.5 h-3.5" />
                        <span>Đang tắt</span>
                      </>
                    ) : (
                      <>
                        <Bell className="w-3.5 h-3.5" />
                        <span>Đang bật</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-extrabold text-slate-900">Âm lượng chuông</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'low', label: 'Nhỏ' },
                        { id: 'medium', label: 'Vừa' },
                        { id: 'high', label: 'To (Bếp ồn)' },
                      ] as Array<{ id: TetSoundVolume; label: string }>
                    ).map(opt => {
                      const active = soundSettings.volume === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const next = saveTetSoundSettings({ volume: opt.id });
                            setSoundSettings(next);
                            const samplePreset =
                              next.sounds.new === 'silent' ? 'ting_ting' : next.sounds.new;
                            playSoundPreset(samplePreset, opt.id);
                          }}
                          className={`py-2 px-2 rounded-xl text-xs font-extrabold border transition ${
                            active
                              ? 'bg-red-700 text-white border-red-700 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-red-300 hover:bg-red-50/40'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                  <span className="text-[11px] font-bold text-slate-700">
                    Thông báo nổi Chrome / Windows
                  </span>
                  {notifPermission === 'granted' ? (
                    <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full">
                      Đã bật
                    </span>
                  ) : notifPermission === 'denied' ? (
                    <span className="text-[11px] font-semibold text-rose-600">
                      Đang bị trình duyệt chặn
                    </span>
                  ) : notifPermission === 'default' ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof Notification !== 'undefined') {
                          Notification.requestPermission()
                            .then(perm => {
                              setNotifPermission(perm);
                              if (perm === 'granted') {
                                showToast('Đã bật thông báo nổi Chrome / Windows!');
                              }
                            })
                            .catch(() => {});
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold text-[11px] transition"
                    >
                      Bật thông báo nổi
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500">Không hỗ trợ</span>
                  )}
                </div>
              </div>

              {/* 3 Independent Per-Event Sound Rows */}
              <div className="space-y-2.5">
                {(
                  [
                    {
                      kind: 'new' as TetRealtimeAlertKind,
                      badge: 'Đơn mới',
                      title: 'Khi có đơn đặt Tết mới',
                      rowClass: 'border-emerald-200 bg-emerald-50/40',
                      badgeClass: 'bg-emerald-600 text-white',
                    },
                    {
                      kind: 'updated' as TetRealtimeAlertKind,
                      badge: 'Sửa đơn',
                      title: 'Khi khách sửa bill đặt Tết',
                      rowClass: 'border-amber-200 bg-amber-50/50',
                      badgeClass: 'bg-amber-500 text-white',
                    },
                    {
                      kind: 'cancelled' as TetRealtimeAlertKind,
                      badge: 'Hủy đơn',
                      title: 'Khi khách hủy đơn đặt Tết',
                      rowClass: 'border-rose-200 bg-rose-50/40',
                      badgeClass: 'bg-rose-600 text-white',
                    },
                  ]
                ).map(item => {
                  const selectedPreset = soundSettings.sounds[item.kind];
                  return (
                    <div
                      key={item.kind}
                      className={`rounded-xl border p-3 space-y-2 ${item.rowClass}`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full ${item.badgeClass}`}
                        >
                          {item.badge}
                        </span>
                        <span className="text-xs font-extrabold text-slate-900">{item.title}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={selectedPreset}
                          onChange={e => {
                            const nextId = e.target.value as TetSoundPresetId;
                            const next = saveTetSoundSettings({
                              sounds: { [item.kind]: nextId },
                            });
                            setSoundSettings(next);
                            if (nextId !== 'silent') {
                              playSoundPreset(nextId, next.volume);
                            }
                          }}
                          className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500"
                        >
                          {TET_SOUND_PRESETS.map(p => (
                            <option key={p.id} value={p.id}>
                              {p.label} — {p.description}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={selectedPreset === 'silent'}
                          onClick={() => playSoundPreset(selectedPreset, soundSettings.volume)}
                          className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:border-red-400 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-800 font-extrabold text-xs flex items-center gap-1 shrink-0 transition"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-red-700" />
                          <span>Nghe thử</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 rounded-b-2xl flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const fresh = resetTetSoundSettings();
                  setSoundSettings(fresh);
                  playSoundPreset(fresh.sounds.new, fresh.volume);
                  showToast('Đã khôi phục chuông mặc định.');
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Mặc định</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSoundModal(false)}
                className="px-5 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white font-black text-xs transition"
              >
                Xong
              </button>
            </div>
          </div>
        </div>
      )}

      {/* K80 Receipt Modal after 1-click Push to POS */}
      <ReceiptModal
        order={receiptOrder}
        settings={receiptSettings}
        isOpen={Boolean(receiptOrder)}
        onClose={() => setReceiptOrder(null)}
      />
    </div>
  );
};
