import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_TET_CONFIG, DEFAULT_TET_DELIVERY_DATES, INITIAL_TET_MENU_2027 } from '../src/data/tetMenu2027.ts';
import {
  aggregateDailyCustomerSummary,
  convertTetPreorderToPosOrderPayload,
  formatTetBillForMessenger,
  generateTetEditToken,
  getDeliveryMethodLabel,
  getFreeShipProgress,
  getTetDishThumbnailUrl,
  isDecimalTetUnit,
  isLegacyNonWebpTetStorageImage,
} from '../src/utils/tetOrder.ts';
import { analyzeCustomerFieldDiffs, resolveTetPreorderCustomer } from '../src/utils/tetCustomerMatcher.ts';
import {
  DEFAULT_TET_SOUND_SETTINGS,
  TET_SOUND_PRESETS,
  classifyTetRealtimeEvent,
  getTetSoundSettings,
  isTetSoundMuted,
  resetTetSoundSettings,
  saveTetSoundSettings,
  setTetSoundMuted,
} from '../src/utils/tetNotificationSound.ts';

console.log('--- RUNNING ADR-0027 TET 2027 UX, EDIT BILL, K80 IMAGE & CRM RESOLUTION TESTS ---');

const PROJECT_ROOT = path.resolve('.');

// ============================================================================
// Block 1: Decimal Kg Items, Free-Ship Progress & Pickup Methods
// ============================================================================
{
  const boAukobe = INITIAL_TET_MENU_2027.find(i => i.stt === 56);
  const salatRongBien = INITIAL_TET_MENU_2027.find(i => i.stt === 40);
  const ucGa = INITIAL_TET_MENU_2027.find(i => i.stt === 42);
  const gaMuoi = INITIAL_TET_MENU_2027.find(i => i.stt === 4);

  assert.ok(boAukobe && isDecimalTetUnit(boAukobe.unit, boAukobe.name), 'STT 56 Bo Aukobe must allow decimal kg');
  assert.ok(salatRongBien, 'STT 40 must exist');
  assert.strictEqual(salatRongBien.name, 'Salat rong biển Hàn Quốc');
  assert.strictEqual(salatRongBien.unit, 'Túi 1kg');
  assert.strictEqual(salatRongBien.preorderPrice, 165000);
  assert.strictEqual(salatRongBien.tetPrice, 170000);
  assert.strictEqual(isDecimalTetUnit(salatRongBien.unit, salatRongBien.name), false, 'STT 40 Salat rong bien sells by whole Túi 1kg');

  assert.ok(ucGa, 'STT 42 must exist');
  assert.strictEqual(ucGa.unit, 'Set 1kg');
  assert.strictEqual(isDecimalTetUnit(ucGa.unit, ucGa.name), false, 'STT 42 Uc ga must sell by whole Set 1kg');
  assert.strictEqual(isDecimalTetUnit('Kg', ucGa.name), false, 'Even legacy Kg unit for Uc ga must force integer step 1');

  assert.ok(gaMuoi && !isDecimalTetUnit(gaMuoi.unit, gaMuoi.name), 'STT 4 Ga ri u muoi must step by integer');
  assert.strictEqual(Math.round(0.5 * boAukobe.preorderPrice), 192500);
  assert.strictEqual(Math.round(2 * salatRongBien.preorderPrice), 330000);

  const p1 = getFreeShipProgress(1800000, 2000000);
  assert.strictEqual(p1.isFreeShip, false);
  assert.strictEqual(p1.remaining, 200000);
  assert.strictEqual(p1.progressPercent, 90);

  const p2 = getFreeShipProgress(2000000, 2000000);
  assert.strictEqual(p2.isFreeShip, true);
  assert.strictEqual(p2.remaining, 0);
  assert.strictEqual(p2.progressPercent, 100);

  assert.strictEqual(getDeliveryMethodLabel('pickup_doi_can'), 'Tự qua lấy tại Đội Cấn');
  assert.strictEqual(getDeliveryMethodLabel('pickup_long_bien'), 'Tự qua lấy tại Long Biên');
  assert.strictEqual(getDeliveryMethodLabel('delivery'), 'Giao tận nơi');

  const tok = generateTetEditToken();
  assert.ok(tok.length >= 16 && /^[a-f0-9]+$/i.test(tok), 'Edit token must be >= 16 hex chars');

  console.log('PASS Block 1: Decimal Kg units, free-ship threshold, pickup labels & edit tokens verified.');
}

// ============================================================================
// Block 2: Daily Customer & Order Aggregation by Lunar Date
// ============================================================================
{
  const sampleOrders = [
    {
      id: 'TET27-A1',
      createdAt: '2026-12-18T03:00:00.000Z',
      customerName: 'Chị Hương',
      customerPhone: '0912345678',
      customerAddress: 'Đội Cấn',
      deliveryMethod: 'pickup_doi_can',
      deliveryDateLunar: '15 âm',
      deliveryDateSolar: '22/01/2027',
      deliveryTimeSlot: 'Thống nhất giờ với shop',
      items: [{ itemId: 'TET_56', stt: 56, name: 'Lõi vai bò vân tuyết Aukobe', unit: 'Kg', qty: 1.5, unitPrice: 385000, lineTotal: 577500 }],
      priceTier: 'preorder',
      subtotal: 577500,
      depositAmount: 0,
      depositPaid: false,
      paymentPreference: 'cod',
      note: '',
      status: 'new',
    },
    {
      // Same customer placing a second order on the same day -> 1 unique customer, 2 orders
      id: 'TET27-A2',
      createdAt: '2026-12-18T04:00:00.000Z',
      customerName: 'Hương Nguyễn',
      customerPhone: '+84 912 345 678',
      customerAddress: '10 Kim Mã',
      deliveryMethod: 'delivery',
      deliveryDateLunar: '15 âm',
      deliveryDateSolar: '22/01/2027',
      deliveryTimeSlot: 'Sáng (8h - 11h30)',
      items: [{ itemId: 'TET_40', stt: 40, name: 'Lườn ngỗng Nga hun khói', unit: 'Kg', qty: 0.5, unitPrice: 170000, lineTotal: 85000 }],
      priceTier: 'preorder',
      subtotal: 85000,
      depositAmount: 0,
      depositPaid: false,
      paymentPreference: 'cod',
      note: '',
      status: 'confirmed',
    },
    {
      // Cancelled order must be excluded
      id: 'TET27-A3',
      createdAt: '2026-12-18T04:30:00.000Z',
      customerName: 'Khách hủy',
      customerPhone: '0999888777',
      customerAddress: '99 Cầu Giấy',
      deliveryMethod: 'delivery',
      deliveryDateLunar: '15 âm',
      deliveryDateSolar: '22/01/2027',
      deliveryTimeSlot: 'Sáng (8h - 11h30)',
      items: [{ itemId: 'TET_01', stt: 1, name: 'Bánh chưng', unit: 'Chiếc', qty: 5, unitPrice: 130000, lineTotal: 650000 }],
      priceTier: 'preorder',
      subtotal: 650000,
      depositAmount: 0,
      depositPaid: false,
      paymentPreference: 'cod',
      note: '',
      status: 'cancelled',
    },
  ];

  const summary = aggregateDailyCustomerSummary(sampleOrders, DEFAULT_TET_DELIVERY_DATES);
  const day15 = summary.find(d => d.lunar === '15 âm');
  assert.ok(day15, 'Day 15 am summary must exist');
  assert.strictEqual(day15.orderCount, 2, 'Must count 2 valid orders on 15 am');
  assert.strictEqual(day15.uniqueCustomerCount, 1, 'Must deduplicate same normalized phone on 15 am');
  assert.strictEqual(day15.pickupCount, 1);
  assert.strictEqual(day15.deliveryCount, 1);
  assert.strictEqual(day15.totalRevenue, 662500);
  assert.strictEqual(day15.totalItemQty, 2);

  const pickupMsg = formatTetBillForMessenger(sampleOrders[0], DEFAULT_TET_CONFIG);
  assert.ok(pickupMsg.includes('Tự qua lấy tại Đội Cấn'));
  assert.ok(pickupMsg.includes('1.5'));

  console.log('PASS Block 2: Daily Lunar customer & order summary verified.');
}

// ============================================================================
// Block 3: CRM Customer Resolution & Sentinel Duplicate Prevention (4A)
// ============================================================================
{
  const crmCustomers = [
    {
      id: 'KH_001',
      name: 'Nguyễn Lan Anh',
      phone: '0912345678',
      phone2: '0988777666',
      address: '12 Hàng Bông, Hoàn Kiếm',
      extraAddresses: ['P1204 Chung cư Times City'],
      debt: 0,
      totalSpent: 1500000,
      orderCount: 3,
    },
    {
      id: 'KH_002',
      name: 'Khách lẻ tại quầy',
      phone: '',
      address: '',
      debt: 0,
      totalSpent: 0,
      orderCount: 0,
    },
    {
      id: 'KH_003',
      name: 'Trần Minh Tuấn',
      phone: '0901112223',
      address: '45 Đội Cấn',
      debt: 0,
      totalSpent: 500000,
      orderCount: 1,
    },
  ];

  // Exact match on phone2 with +84 formatting and shortened alias name
  const matchPhone2 = resolveTetPreorderCustomer(
    { customerName: 'Lan Anh FB', customerPhone: '+84 988 777 666' },
    crmCustomers
  );
  assert.strictEqual(matchPhone2.matchType, 'exact_phone');
  assert.strictEqual(matchPhone2.autoMatchedCustomer?.id, 'KH_001');

  // POS conversion must anchor Order.customerName to CRM canonical name so Sentinel never flags differingNames!
  const samplePickupPreorder = {
    id: 'TET27-CRM1',
    createdAt: '2026-12-18T05:00:00.000Z',
    customerName: 'Lan Anh FB',
    customerPhone: '0988777666',
    customerAddress: 'Tự qua lấy tại Đội Cấn',
    deliveryMethod: 'pickup_doi_can',
    deliveryDateLunar: '23 âm',
    deliveryDateSolar: '30/01/2027',
    deliveryTimeSlot: 'Thống nhất giờ với shop',
    items: [{ itemId: 'TET_11', stt: 11, name: 'Chim câu quay sơ', unit: 'Con', qty: 2, unitPrice: 160000, lineTotal: 320000 }],
    priceTier: 'preorder',
    subtotal: 320000,
    depositAmount: 0,
    depositPaid: false,
    paymentPreference: 'cod',
    note: '',
    status: 'new',
  };
  const posOrder = convertTetPreorderToPosOrderPayload(
    samplePickupPreorder,
    'KH_001',
    crmCustomers[0]
  );
  assert.strictEqual(posOrder.customerId, 'KH_001');
  assert.strictEqual(posOrder.customerName, 'Nguyễn Lan Anh', 'POS order must use canonical CRM customer name');
  assert.strictEqual(posOrder.orderType, 'direct', 'Self-pickup preorder maps to direct POS orderType');
  assert.ok(posOrder.shippingNote.includes('TỰ QUA LẤY TẠI ĐỘI CẤN'));
  assert.ok(posOrder.shippingNote.includes('Tên đặt Tết: Lan Anh FB'));

  // Tone-clean name collision with new phone must flag possible_name instead of silent mismatch
  const matchName = resolveTetPreorderCustomer(
    { customerName: 'Tran Minh Tuan', customerPhone: '0977666555' },
    crmCustomers
  );
  assert.strictEqual(matchName.matchType, 'possible_name');
  assert.strictEqual(matchName.autoMatchedCustomer, null);
  assert.strictEqual(matchName.nameMatches[0]?.id, 'KH_003');

  // Diffs must detect new phone, NOT treat pickup string as new home address
  const diffsPickup = analyzeCustomerFieldDiffs(
    {
      customerName: 'Tran Minh Tuan',
      customerPhone: '0977666555',
      customerAddress: 'Tự qua lấy tại Long Biên',
      deliveryMethod: 'pickup_long_bien',
    },
    crmCustomers[2]
  );
  assert.strictEqual(diffsPickup.hasNewPhone, true);
  assert.strictEqual(diffsPickup.hasNewAddress, false, 'Pickup hub string must never suggest adding to customer home addresses');

  // Generic name must never match Khách lẻ tại quầy
  const matchGeneric = resolveTetPreorderCustomer(
    { customerName: 'Khach le', customerPhone: '0933444555' },
    crmCustomers
  );
  assert.strictEqual(matchGeneric.matchType, 'none');

  console.log('PASS Block 3: CRM Customer Resolution & Sentinel conflict prevention verified.');
}

// ============================================================================
// Block 4: Schema Parity & UI Implementation Contracts
// ============================================================================
{
  const rootSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase_schema.sql'), 'utf8');
  const docsSql = fs.readFileSync(path.join(PROJECT_ROOT, 'docs/supabase_schema.sql'), 'utf8');
  const supaTs = fs.readFileSync(path.join(PROJECT_ROOT, 'src/services/tetSupabase.ts'), 'utf8');
  const mainSupaTs = fs.readFileSync(path.join(PROJECT_ROOT, 'src/services/supabase.ts'), 'utf8');

  for (const [label, src] of [
    ['supabase_schema.sql', rootSql],
    ['docs/supabase_schema.sql', docsSql],
    ['src/services/tetSupabase.ts', supaTs],
    ['src/services/supabase.ts', mainSupaTs],
  ]) {
    assert.ok(src.includes('delivery_method'), `${label} must include delivery_method`);
    assert.ok(src.includes('edit_token'), `${label} must include edit_token`);
    assert.ok(src.includes('linked_customer_id'), `${label} must include linked_customer_id`);
    assert.ok(
      src.includes('update_tet_preorder_by_token'),
      `${label} must define update_tet_preorder_by_token RPC`
    );
    assert.ok(
      src.includes('cancel_tet_preorder_by_token'),
      `${label} must define cancel_tet_preorder_by_token RPC`
    );
  }

  const orderPageSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/pages/TetOrderPage.tsx'), 'utf8');
  assert.ok(!orderPageSrc.includes('buildTetVietQrUrl'), 'TetOrderPage must remove VietQR payment section');
  assert.ok(!orderPageSrc.includes('tetPaymentPref'), 'TetOrderPage must remove payment radio inputs');
  assert.ok(!orderPageSrc.includes('dish.description'), 'TetOrderPage must not render dish descriptions');
  assert.ok(!orderPageSrc.includes('activeDish.description'), 'TetOrderPage modal must not render dish descriptions');
  assert.ok(orderPageSrc.includes('pickup_doi_can') && orderPageSrc.includes('pickup_long_bien'), 'Must support Đội Cấn & Long Biên pickup options');
  assert.ok(orderPageSrc.includes('renderTetBillK80Image'), 'Must support K80 PNG bill image rendering');
  assert.ok(orderPageSrc.includes('updatePublicTetPreorderByToken'), 'Must support post-submit Edit Bill');
  assert.ok(orderPageSrc.includes('cancelPublicTetPreorderByToken'), 'Must support token-verified Cloud bill cancellation');
  assert.ok(orderPageSrc.includes('handleClearDraftBill'), 'Must support clearing draft bill');
  assert.ok(orderPageSrc.includes('handleCancelSubmittedOrder'), 'Must support cancelling submitted bill');
  assert.ok(orderPageSrc.includes('handleRemoveOrderFromLocalHistory'), 'Must support removing bill from local history');
  assert.ok(orderPageSrc.includes('freeShipProgress'), 'Must display free-ship progress nudge');

  const pizza = INITIAL_TET_MENU_2027.find(i => i.stt === 44);
  assert.strictEqual(pizza?.name, 'Pizza chảo sâu size 16cm', 'STT 44 Pizza name must omit "(4 vị: ...)"');
  assert.strictEqual(pizza?.variants?.length, 4, 'STT 44 Pizza must keep all 4 variants');

  const billImageSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/utils/tetBillImage.ts'), 'utf8');
  assert.ok(
    !billImageSrc.includes('(${it.unit})'),
    'tetBillImage.ts must omit parenthetical unit next to qty × unitPrice'
  );
  assert.ok(
    !orderPageSrc.includes('{formatDisplayQty(it.qty)} × {formatVND(it.unitPrice)} ({it.unit})'),
    'TetOrderPage.tsx Confirmed Bill must omit parenthetical unit next to qty × unitPrice'
  );

  // Image optimization & display contracts
  const sampleWebp = 'https://lfbrlicpptedjypryswo.supabase.co/storage/v1/object/public/tet-menu-images/dishes/TET_54_12345.webp';
  const sampleThumb = 'https://lfbrlicpptedjypryswo.supabase.co/storage/v1/object/public/tet-menu-images/dishes/TET_54_12345_thumb.webp';
  const sampleJpg = 'https://lfbrlicpptedjypryswo.supabase.co/storage/v1/object/public/tet-menu-images/dishes/TET_54_12345.jpg';
  const sampleExt = 'https://example.com/photo.webp';
  assert.strictEqual(getTetDishThumbnailUrl(sampleWebp), sampleThumb);
  assert.strictEqual(getTetDishThumbnailUrl(sampleThumb), sampleThumb, 'Must not double-append _thumb');
  assert.strictEqual(getTetDishThumbnailUrl(sampleJpg), sampleJpg, 'Legacy JPG must stay unchanged');
  assert.strictEqual(getTetDishThumbnailUrl(sampleExt), sampleExt, 'External URL must stay unchanged');
  assert.strictEqual(isLegacyNonWebpTetStorageImage(sampleJpg), true);
  assert.strictEqual(isLegacyNonWebpTetStorageImage(sampleWebp), false);
  assert.strictEqual(isLegacyNonWebpTetStorageImage(sampleExt), false);

  const adminPageSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/pages/TetAdminPage.tsx'), 'utf8');
  assert.ok(orderPageSrc.includes('object-contain'), 'TetOrderPage modal must use object-contain to prevent portrait cropping');
  assert.ok(orderPageSrc.includes('getTetDishThumbnailUrl') && orderPageSrc.includes('decoding="async"'), 'TetOrderPage list cards must use thumbnails & async decoding');
  assert.ok(orderPageSrc.includes('tet-logo.webp'), 'TetOrderPage header must default to optimized tet-logo.webp');
  assert.ok(
    adminPageSrc.includes('loading="lazy"') &&
      adminPageSrc.includes('decoding="async"') &&
      adminPageSrc.includes('reoptimizeLegacyTetDishImages'),
    'TetAdminPage must lazy-load thumbnails and expose batch WebP re-optimizer'
  );
  assert.ok(fs.existsSync(path.join(PROJECT_ROOT, 'public/tet-logo.webp')), 'public/tet-logo.webp must exist');
  const logoPngBytes = fs.statSync(path.join(PROJECT_ROOT, 'public/tet-logo.png')).size;
  assert.ok(logoPngBytes < 120 * 1024, `public/tet-logo.png must be compressed < 120 KB (got ${Math.round(logoPngBytes / 1024)} KB)`);

  assert.ok(adminPageSrc.includes('CustomerCombobox'), 'TetAdminPage must embed CustomerCombobox');
  assert.ok(adminPageSrc.includes('aggregateDailyCustomerSummary'), 'TetAdminPage must compute daily customer stats');
  assert.ok(adminPageSrc.includes('handleQuickDishImageUpload'), 'TetAdminPage must provide 1-tap dish image upload');
  assert.ok(adminPageSrc.includes('handleAddCategory'), 'TetAdminPage must allow dynamic categories');
  assert.ok(adminPageSrc.includes('playTingTingSound') && adminPageSrc.includes("'admin-page'"), 'TetAdminPage must expose Ting Ting controls and unique Realtime channel');
  assert.ok(
    adminPageSrc.includes('TET_SOUND_PRESETS') &&
      adminPageSrc.includes('saveTetSoundSettings') &&
      adminPageSrc.includes('playSoundPreset') &&
      adminPageSrc.includes('showSoundModal'),
    'TetAdminPage must integrate per-event sound picker modal'
  );

  // Per-event sound preset catalog & localStorage persistence checks
  assert.ok(TET_SOUND_PRESETS.length >= 9, 'Must provide at least 9 sound presets including silent');
  for (const requiredId of [
    'ting_ting',
    'shopee_3note',
    'cash_register',
    'iphone_tritone',
    'double_alert',
    'soft_cancel',
    'silent',
  ]) {
    assert.ok(
      TET_SOUND_PRESETS.some(p => p.id === requiredId),
      `Sound preset catalog must include ${requiredId}`
    );
  }
  assert.notStrictEqual(
    DEFAULT_TET_SOUND_SETTINGS.sounds.new,
    DEFAULT_TET_SOUND_SETTINGS.sounds.updated,
    'Default new and updated sounds must differ'
  );
  assert.notStrictEqual(
    DEFAULT_TET_SOUND_SETTINGS.sounds.new,
    DEFAULT_TET_SOUND_SETTINGS.sounds.cancelled,
    'Default new and cancelled sounds must differ'
  );
  assert.notStrictEqual(
    DEFAULT_TET_SOUND_SETTINGS.sounds.updated,
    DEFAULT_TET_SOUND_SETTINGS.sounds.cancelled,
    'Default updated and cancelled sounds must differ'
  );

  const prevLocalStorage = globalThis.localStorage;
  const memStore = new Map();
  globalThis.localStorage = {
    getItem: k => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => {
      memStore.set(String(k), String(v));
    },
    removeItem: k => {
      memStore.delete(String(k));
    },
    clear: () => {
      memStore.clear();
    },
    key: i => Array.from(memStore.keys())[i] ?? null,
    get length() {
      return memStore.size;
    },
  };
  try {
    const saved = saveTetSoundSettings({
      volume: 'high',
      sounds: { new: 'cash_register', updated: 'shopee_3note' },
    });
    assert.strictEqual(saved.volume, 'high');
    assert.strictEqual(saved.sounds.new, 'cash_register');
    assert.strictEqual(saved.sounds.updated, 'shopee_3note');
    assert.strictEqual(saved.sounds.cancelled, DEFAULT_TET_SOUND_SETTINGS.sounds.cancelled);

    const loaded = getTetSoundSettings();
    assert.deepStrictEqual(loaded, saved, 'Sound settings must round-trip cleanly');

    memStore.set(
      'mxc_tet_sound_settings_v1',
      JSON.stringify({
        muted: false,
        volume: 'mega_invalid',
        sounds: { new: 'invalid_sound', updated: 'doorbell_dingdong', cancelled: 'broken' },
      })
    );
    const sanitized = getTetSoundSettings();
    assert.strictEqual(sanitized.volume, DEFAULT_TET_SOUND_SETTINGS.volume);
    assert.strictEqual(sanitized.sounds.new, DEFAULT_TET_SOUND_SETTINGS.sounds.new);
    assert.strictEqual(sanitized.sounds.updated, 'doorbell_dingdong');
    assert.strictEqual(sanitized.sounds.cancelled, DEFAULT_TET_SOUND_SETTINGS.sounds.cancelled);

    setTetSoundMuted(true);
    assert.strictEqual(isTetSoundMuted(), true);
    assert.strictEqual(getTetSoundSettings().muted, true);

    const reset = resetTetSoundSettings();
    assert.deepStrictEqual(reset, DEFAULT_TET_SOUND_SETTINGS);
    assert.strictEqual(isTetSoundMuted(), false);
  } finally {
    globalThis.localStorage = prevLocalStorage;
  }

  const layoutSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/components/layout/Layout.tsx'), 'utf8');
  assert.ok(layoutSrc.includes('TetRealtimeNotifier'), 'Layout.tsx must mount global TetRealtimeNotifier for all POS pages');

  // Realtime event classifier checks (no false alarms on staff edits or push-to-POS)
  assert.strictEqual(classifyTetRealtimeEvent('INSERT', { id: 'TET27-1' }, null, false), 'new');
  assert.strictEqual(
    classifyTetRealtimeEvent('UPDATE', { id: 'TET27-1', status: 'new', linked_pos_order_id: null }, { id: 'TET27-1', status: 'new', linked_pos_order_id: null }, false),
    'updated'
  );
  assert.strictEqual(
    classifyTetRealtimeEvent('UPDATE', { id: 'TET27-1', status: 'cancelled', linked_pos_order_id: null }, { id: 'TET27-1', status: 'new', linked_pos_order_id: null }, false),
    'cancelled'
  );
  assert.strictEqual(
    classifyTetRealtimeEvent('UPDATE', { id: 'TET27-1', status: 'new', linked_pos_order_id: null }, { id: 'TET27-1', status: 'new', linked_pos_order_id: null }, true),
    null,
    'Staff self-edit must suppress alert'
  );
  assert.strictEqual(
    classifyTetRealtimeEvent('UPDATE', { id: 'TET27-1', status: 'pushed_to_pos', linked_pos_order_id: 'HD100' }, { id: 'TET27-1', status: 'confirmed', linked_pos_order_id: null }, false),
    null,
    'Pushing order to POS must suppress alert'
  );

  console.log('PASS Block 4: Schema parity & UI contracts verified.');
}

console.log('ALL ADR-0027 TESTS PASSED.');
