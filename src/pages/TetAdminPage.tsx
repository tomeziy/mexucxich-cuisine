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
  Banknote,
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
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { Order } from '../types';
import type {
  TetMenuItem,
  TetMenuVariant,
  TetPreorder,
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
  saveTetConfigToCloud,
  seedTetMenuToCloud,
  subscribeToTetPreordersRealtime,
  updateTetPreorderInCloud,
  uploadTetDishImage,
  upsertTetMenuItemToCloud,
} from '../services/tetSupabase';
import {
  aggregateKitchenSummaryByDate,
  convertTetPreorderToPosOrderPayload,
  copyTextReliable,
} from '../utils/tetOrder';
import { formatVND } from '../utils/format';
import { removeVietnameseTones } from '../utils/vietnamese';
import { isPhoneMatching, normalizeVietnamesePhone } from '../utils/excel';
import { ReceiptModal } from '../components/pos/ReceiptModal';

type AdminTab = 'orders' | 'kitchen' | 'menu';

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
  const { customers, addCustomer, createOrder, receiptSettings, currentUser } = useStore();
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

  // Orders filter
  const [orderSearch, setOrderSearch] = useState<string>('');
  const [orderDateFilter, setOrderDateFilter] = useState<string>('ALL');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('ALL');

  // Kitchen summary filter
  const [kitchenDateFilter, setKitchenDateFilter] = useState<string>('ALL');

  // Menu filter & modal
  const [menuSearch, setMenuSearch] = useState<string>('');
  const [menuCatFilter, setMenuCatFilter] = useState<string>('ALL');
  const [editingDish, setEditingDish] = useState<TetMenuItem | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState<boolean>(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState<boolean>(false);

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
    });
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
    return {
      totalCount: active.length,
      newCount: preorders.filter(o => o.status === 'new').length,
      totalRevenue: active.reduce((s, o) => s + (o.subtotal || 0), 0),
      totalDeposited: active
        .filter(o => o.depositPaid)
        .reduce((s, o) => s + (o.depositAmount || 0), 0),
    };
  }, [preorders]);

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

    const normPhone = normalizeVietnamesePhone(preorder.customerPhone || '');
    let matchedCustomer = customers.find(
      c =>
        (c.phone && normPhone && isPhoneMatching(c.phone, normPhone)) ||
        (c.phone2 && normPhone && isPhoneMatching(c.phone2, normPhone))
    );

    if (!matchedCustomer) {
      matchedCustomer = addCustomer({
        name: preorder.customerName || 'Khách đặt Tết',
        phone: normPhone || preorder.customerPhone || '',
        address: preorder.customerAddress || '',
      });
    }

    const posPayload = convertTetPreorderToPosOrderPayload(preorder, matchedCustomer.id);
    const createdPosOrder = createOrder(posPayload);

    setPreorders(prev =>
      prev.map(o =>
        o.id === preorder.id
          ? { ...o, status: 'pushed_to_pos', linkedPosOrderId: createdPosOrder.id }
          : o
      )
    );
    const updRes = await updateTetPreorderInCloud(preorder.id, {
      status: 'pushed_to_pos',
      linkedPosOrderId: createdPosOrder.id,
    });

    setReceiptOrder(createdPosOrder);
    if (!updRes.success) {
      showToast(
        `Đã đẩy đơn POS #${createdPosOrder.id} nhưng chưa đồng bộ trạng thái Tết lên Cloud: ${updRes.error}`
      );
    } else {
      showToast(`Đã đẩy đơn Tết #${preorder.id} sang POS (#${createdPosOrder.id})!`);
    }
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
      'Địa Chỉ': o.customerAddress,
      'Ngày Giao (Âm)': o.deliveryDateLunar,
      'Ngày Giao (Dương)': o.deliveryDateSolar,
      'Khung Giờ': o.deliveryTimeSlot,
      'Danh Sách Món': o.items
        .map(it => `${it.name}${it.variantLabel ? ` (${it.variantLabel})` : ''} x${it.qty}`)
        .join('; '),
      'Tổng Tiền': o.subtotal,
      'Tiền Cọc': o.depositAmount,
      'Đã Cọc': o.depositPaid ? 'Có' : 'Chưa',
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
    const rows = kitchenRows.map(r => ({
      STT: r.stt,
      'Tên Món': r.variantLabel ? `${r.name} (${r.variantLabel})` : r.name,
      'Quy Cách': r.unit,
      'Tổng Số Lượng': r.totalQty,
      'Số Đơn Đặt': r.orderCount,
      'Chi Tiết Theo Ngày Âm': Object.entries(r.byDate)
        .map(([d, q]) => `${d}: ${q}`)
        .join(' | '),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'LichBepTet');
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
      return existing ? { ...seed, ...existing } : seed;
    });
    // Preserve custom staff-added dishes alongside the 79 PDF seed items
    const customDishes = menuItems.filter(m => !seedIdSet.has(m.id));
    const mergedItems = [...mergedSeed, ...customDishes];
    const res = await seedTetMenuToCloud(mergedItems, config);
    setIsSaving(false);
    if (!res.success) {
      showToast(`Không nạp được lên Cloud: ${res.error || 'Hãy chạy SQL tạo bảng Tết trước'}`);
      return;
    }
    setMenuItems(mergedItems);
    setCloudItemCount(res.count);
    showToast(`Đã đồng bộ đủ ${res.count} món Tết 2027 lên Cloud!`);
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
      category: TET_CATEGORIES[0],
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
      const res = await uploadTetDishImage(file, 'tet_brand_logo');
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
            <div className="bg-white rounded-2xl p-3.5 border border-rose-200 shadow-2xs">
              <p className="text-[11px] font-bold text-rose-600">Đơn mới chưa chốt</p>
              <p className="text-2xl font-black text-rose-700 mt-0.5">{orderStats.newCount}</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-2xs">
              <p className="text-[11px] font-bold text-slate-500">Doanh thu dự kiến</p>
              <p className="text-xl font-black text-red-700 mt-0.5">{formatVND(orderStats.totalRevenue)}</p>
            </div>
            <div className="bg-white rounded-2xl p-3.5 border border-emerald-200 shadow-2xs">
              <p className="text-[11px] font-bold text-emerald-700">Tiền cọc đã thu</p>
              <p className="text-xl font-black text-emerald-700 mt-0.5">{formatVND(orderStats.totalDeposited)}</p>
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
                            Giao {ord.deliveryDateLunar} ({ord.deliveryDateSolar})
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Đặt lúc {new Date(ord.createdAt).toLocaleString('vi-VN')} • {ord.deliveryTimeSlot}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-base font-black text-red-700">{formatVND(ord.subtotal)}</p>
                        {ord.depositAmount > 0 && (
                          <p className="text-[11px] font-bold text-slate-600">
                            Cọc: {formatVND(ord.depositAmount)}{' '}
                            <span className={ord.depositPaid ? 'text-emerald-600' : 'text-amber-600'}>
                              ({ord.depositPaid ? 'Đã thu' : 'Chưa thu'})
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-xl p-2.5 text-xs space-y-0.5">
                      <p className="font-bold text-slate-900">
                        {ord.customerName} • <span className="font-mono">{ord.customerPhone}</span>
                      </p>
                      <p className="text-slate-600">{ord.customerAddress}</p>
                      {ord.note && <p className="text-amber-800 italic">Ghi chú: {ord.note}</p>}
                      {ord.linkedPosOrderId && (
                        <p className="text-emerald-700 font-bold">
                          Đã đẩy sang đơn POS: #{ord.linkedPosOrderId}
                        </p>
                      )}
                    </div>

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
                              × {it.qty} ({it.unit})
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
                            <span>Xác nhận đơn</span>
                          </button>
                        )}
                        {!ord.depositPaid && ord.depositAmount > 0 && ord.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateOrderStatus(
                                ord,
                                ord.status === 'new' ? 'deposited' : ord.status,
                                true
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold flex items-center gap-1"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>Đánh dấu đã cọc</span>
                          </button>
                        )}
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
      {/* TAB 2: TỔNG HỢP BẾP THEO NGÀY */}
      {/* =================================================================== */}
      {activeTab === 'kitchen' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-black text-base text-slate-900">
                Bảng Tổng hợp Số lượng Món cần Chuẩn bị (Bếp)
              </h2>
              <p className="text-xs text-slate-500">
                Tự động cộng dồn số lượng từng món từ tất cả đơn hợp lệ (trừ đơn đã hủy).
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
                disabled={kitchenRows.length === 0}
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
                          {row.totalQty}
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
                              {lunar}: <b>{q}</b>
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
                <option value="ALL">Tất cả 6 nhóm ({menuItems.length} món)</option>
                {TET_CATEGORIES.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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

          {/* Dish Management Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredMenuItems.map(dish => (
              <div
                key={dish.id}
                className={`bg-white rounded-2xl border p-3 flex gap-3 shadow-2xs ${
                  !dish.isActive ? 'opacity-50 border-slate-200' : 'border-slate-200'
                }`}
              >
                <div className="w-16 h-16 rounded-xl bg-amber-50 border border-amber-200 shrink-0 overflow-hidden flex items-center justify-center relative">
                  {dish.imageUrl ? (
                    <img src={dish.imageUrl} alt={dish.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-2xl">{dish.emoji || '🧧'}</span>
                  )}
                  <span className="absolute top-0.5 left-0.5 bg-slate-900/75 text-white text-[9px] font-bold px-1 rounded">
                    #{dish.stt}
                  </span>
                </div>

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

          {/* Storefront Config Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base text-slate-900">
                Cài đặt Trang Đặt Đồ Tết & Chuyển khoản VietQR
              </h3>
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
                <label className="font-bold text-slate-600 block mb-1">Tỷ lệ cọc mặc định (%)</label>
                <select
                  value={config.depositPercent}
                  onChange={e => setConfig(c => ({ ...c, depositPercent: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  <option value={0}>0% (Không bắt cọc)</option>
                  <option value={30}>30% tổng đơn</option>
                  <option value={50}>50% tổng đơn (Khuyên dùng)</option>
                  <option value={100}>100% chuyển khoản</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Mã Ngân hàng VietQR</label>
                <input
                  type="text"
                  value={config.bankCode}
                  onChange={e => setConfig(c => ({ ...c, bankCode: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Số tài khoản nhận cọc</label>
                <input
                  type="text"
                  value={config.bankAccount}
                  onChange={e => setConfig(c => ({ ...c, bankAccount: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold"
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
                <label className="font-bold text-slate-600 block mb-1">Ghi chú chuyển khoản</label>
                <input
                  type="text"
                  value={config.bankNote}
                  onChange={e => setConfig(c => ({ ...c, bankNote: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-medium"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Chủ tài khoản</label>
                <input
                  type="text"
                  value={config.bankAccountName}
                  onChange={e => setConfig(c => ({ ...c, bankAccountName: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div className="md:col-span-3 bg-amber-50/60 border border-amber-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-xl border-2 border-amber-400 bg-red-900 overflow-hidden shrink-0 flex items-center justify-center">
                    <img
                      src={(config.logoUrl || '').trim() || `${(import.meta as any).env?.BASE_URL || '/'}tet-logo.png`}
                      alt="Logo Tết"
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
                  {TET_CATEGORIES.map(c => (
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

            <div>
              <label className="font-bold text-slate-600 block mb-1">Mô tả chi tiết món</label>
              <textarea
                rows={3}
                value={editingDish.description}
                onChange={e =>
                  setEditingDish(d => (d ? { ...d, description: e.target.value } : null))
                }
                placeholder="Thành phần, cách chế biến, hướng dẫn bảo quản..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-medium resize-none"
              />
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
