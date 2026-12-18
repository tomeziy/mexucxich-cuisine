import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TET_CONFIG,
  DEFAULT_TET_DELIVERY_DATES,
  INITIAL_TET_MENU_2027,
  TET_CATEGORIES,
} from '../src/data/tetMenu2027.ts';
import {
  aggregateKitchenSummaryByDate,
  buildTetVietQrUrl,
  calculateTetDeposit,
  convertTetPreorderToPosOrderPayload,
  formatTetBillForMessenger,
  getEffectiveTetItemPrice,
} from '../src/utils/tetOrder.ts';

console.log('--- RUNNING ADR-0026 TET 2027 STOREFRONT & POS TESTS ---');

const PROJECT_ROOT = path.resolve('.');

// ============================================================================
// Block 1: 79-item Menu Seed & 2027 Lunar-to-Solar Schedule Integrity
// ============================================================================
{
  assert.strictEqual(INITIAL_TET_MENU_2027.length, 79, 'INITIAL_TET_MENU_2027 must contain all 79 PDF items');
  const sttSet = new Set();
  for (const item of INITIAL_TET_MENU_2027) {
    assert.ok(item.stt >= 1 && item.stt <= 79, `Unexpected STT ${item.stt}`);
    assert.ok(!sttSet.has(item.stt), `Duplicate STT ${item.stt}`);
    sttSet.add(item.stt);
    assert.ok(item.name && item.unit && item.category, `Missing fields on STT ${item.stt}`);
    assert.strictEqual(item.description, '', `Description must be stripped on STT ${item.stt}`);
    assert.ok(item.preorderPrice > 0 && item.tetPrice > 0, `Positive prices required on STT ${item.stt}`);
    assert.ok(TET_CATEGORIES.includes(item.category), `Unknown category on STT ${item.stt}: ${item.category}`);
  }
  const chimQuay = INITIAL_TET_MENU_2027.find(i => i.stt === 11);
  assert.ok(chimQuay && chimQuay.preorderPrice === 160000 && chimQuay.tetPrice === 170000, 'STT 11 Chim cau quay so must be 160k / 170k');
  assert.strictEqual(sttSet.size, 79);

  // Variant checks from PDF (#2, #3, #26, #38, #44)
  for (const sttWithVariants of [2, 3, 26, 38, 44]) {
    const found = INITIAL_TET_MENU_2027.find(i => i.stt === sttWithVariants);
    assert.ok(found && Array.isArray(found.variants) && found.variants.length >= 2, `STT ${sttWithVariants} must define variants`);
  }

  // Verified 2027 Lunar -> Solar delivery schedule (15 am -> 27 am, 13 dates)
  assert.strictEqual(DEFAULT_TET_DELIVERY_DATES.length, 13, 'Must cover 15 am through 27 am (13 dates)');
  assert.strictEqual(DEFAULT_TET_DELIVERY_DATES[0].lunar, '15 âm');
  assert.strictEqual(DEFAULT_TET_DELIVERY_DATES[0].solar, '22/01/2027');
  assert.strictEqual(DEFAULT_TET_DELIVERY_DATES[8].lunar, '23 âm');
  assert.strictEqual(DEFAULT_TET_DELIVERY_DATES[8].solar, '30/01/2027');
  assert.strictEqual(DEFAULT_TET_DELIVERY_DATES[12].lunar, '27 âm');
  assert.strictEqual(DEFAULT_TET_DELIVERY_DATES[12].solar, '03/02/2027');

  console.log('PASS Block 1: All 79 PDF items & 2027 Lunar-to-Solar schedule verified.');
}

// ============================================================================
// Block 2: Pricing, Deposit, VietQR, Messenger Bill & Kitchen Summary Math
// ============================================================================
{
  const hanhPhi = INITIAL_TET_MENU_2027.find(i => i.stt === 26);
  assert.strictEqual(getEffectiveTetItemPrice(hanhPhi, 'preorder', '200g'), 70000);
  assert.strictEqual(getEffectiveTetItemPrice(hanhPhi, 'preorder', '300g'), 100000);
  assert.strictEqual(getEffectiveTetItemPrice(hanhPhi, 'tet', '300g'), 110000);

  assert.strictEqual(calculateTetDeposit(335000, 50, 'deposit'), 168000);
  assert.strictEqual(calculateTetDeposit(335000, 50, 'full'), 335000);
  assert.strictEqual(calculateTetDeposit(335000, 50, 'cod'), 0);

  const qr = buildTetVietQrUrl(DEFAULT_TET_CONFIG, 168000, 'TET27-8888', 'Chị Lan');
  assert.ok(qr.includes('TCB-10520110621010-compact2.png'));
  assert.ok(qr.includes('amount=168000'));

  const sampleOrders = [
    {
      id: 'TET27-1001',
      createdAt: '2026-12-16T05:00:00.000Z',
      customerName: 'Chị Lan',
      customerPhone: '0912345678',
      customerAddress: '12 Hàng Bông',
      deliveryDateLunar: '23 âm',
      deliveryDateSolar: '30/01/2027',
      deliveryTimeSlot: 'Sáng (8h - 11h30)',
      items: [
        { itemId: 'TET_04', stt: 4, name: 'Gà ri ủ muối', unit: '1,1 – 1,2kg', qty: 2, unitPrice: 260000, lineTotal: 520000 },
        { itemId: 'TET_26', stt: 26, variantId: '300g', variantLabel: 'Hũ 300g', name: 'Hành ta Kinh Môn phi giòn', unit: '200/300g - Hũ 300g', qty: 1, unitPrice: 100000, lineTotal: 100000 },
      ],
      priceTier: 'preorder',
      subtotal: 620000,
      depositAmount: 310000,
      depositPaid: true,
      paymentPreference: 'deposit',
      note: 'Gà chặt sẵn',
      status: 'deposited',
    },
    {
      id: 'TET27-1002',
      createdAt: '2026-12-16T06:00:00.000Z',
      customerName: 'Anh Minh',
      customerPhone: '0987654321',
      customerAddress: '88 Láng Hạ',
      deliveryDateLunar: '23 âm',
      deliveryDateSolar: '30/01/2027',
      deliveryTimeSlot: 'Chiều (13h30 - 17h30)',
      items: [
        { itemId: 'TET_04', stt: 4, name: 'Gà ri ủ muối', unit: '1,1 – 1,2kg', qty: 1, unitPrice: 260000, lineTotal: 260000 },
      ],
      priceTier: 'preorder',
      subtotal: 260000,
      depositAmount: 0,
      depositPaid: false,
      paymentPreference: 'cod',
      note: '',
      status: 'cancelled',
    },
  ];

  const msgText = formatTetBillForMessenger(sampleOrders[0], DEFAULT_TET_CONFIG);
  assert.ok(msgText.includes('ĐƠN ĐẶT ĐỒ TẾT 2027 - #TET27-1001'));
  assert.ok(msgText.includes('620.000đ') && msgText.includes('23 âm (30/01/2027)'));
  assert.ok(!msgText.includes('(Hũ 300g) (200/300g - Hũ 300g)'), 'Messenger bill must not duplicate variant labels');
  assert.ok(!msgText.includes('Tiền cọc:') && !msgText.includes('CK: '), 'Messenger bill must omit storefront payment/bank transfer lines');

  // Cancelled order must be excluded from kitchen totals
  const kitchen = aggregateKitchenSummaryByDate(sampleOrders, '23 âm');
  const chickenRow = kitchen.find(r => r.stt === 4);
  assert.ok(chickenRow && chickenRow.totalQty === 2 && chickenRow.orderCount === 1);

  const posPayload = convertTetPreorderToPosOrderPayload(sampleOrders[0], 'KH_999');
  assert.strictEqual(posPayload.orderType, 'delivery');
  assert.strictEqual(posPayload.paymentMethod, 'partial');
  assert.strictEqual(posPayload.paidAmount, 310000);
  assert.strictEqual(posPayload.debtAmount, 310000);
  assert.ok(posPayload.shippingNote.includes('TET27-1001'));

  // Regression check: unpaid / COD order must book as 'debt' (paidAmount: 0, debtAmount: total), never paid cash
  const codOrder = {
    ...sampleOrders[1],
    status: 'confirmed',
    items: [{ ...sampleOrders[1].items[0], note: 'Không lấy đầu cổ' }],
  };
  const codPayload = convertTetPreorderToPosOrderPayload(codOrder, 'KH_888');
  assert.strictEqual(codPayload.paymentMethod, 'debt');
  assert.strictEqual(codPayload.paidAmount, 0);
  assert.strictEqual(codPayload.debtAmount, 260000);
  assert.strictEqual(codPayload.cashGiven, 0);
  assert.ok(codPayload.items[0].name.includes('[Không lấy đầu cổ]'), 'Item note must propagate to POS OrderItem');

  console.log('PASS Block 2: Pricing, deposit, VietQR, Messenger bill, kitchen summary & POS conversion verified.');
}

// ============================================================================
// Block 3: Route Isolation & Supabase RLS Security Contracts
// ============================================================================
{
  const appSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/App.tsx'), 'utf8');
  const tetRouteIdx = appSrc.indexOf('path="/dat-tet"');
  const storeProviderIdx = appSrc.indexOf('<StoreProvider>');
  assert.ok(
    tetRouteIdx !== -1 && storeProviderIdx !== -1 && tetRouteIdx < storeProviderIdx,
    '/dat-tet public route must stay isolated outside <StoreProvider>'
  );
  assert.ok(appSrc.includes('lazy('), 'App.tsx must lazy-load routes so #/dat-tet skips heavy POS + xlsx bundle');

  const sqlSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase_schema.sql'), 'utf8');
  assert.ok(sqlSrc.includes('grant select on public.tet_config to anon;'));
  assert.ok(sqlSrc.includes('grant select on public.tet_menu_items to anon;'));
  assert.ok(sqlSrc.includes('grant insert on public.tet_preorders to anon;'));
  assert.ok(!sqlSrc.includes('grant select on public.tet_preorders to anon;'), 'anon must never read tet_preorders');
  assert.ok(
    sqlSrc.includes('jsonb_array_length(items) between 1 and 50') &&
      sqlSrc.includes('subtotal >= 0') &&
      sqlSrc.includes('enforce_tet_preorder_integrity') &&
      sqlSrc.includes('trg_enforce_tet_preorder_integrity'),
    'supabase_schema.sql must enforce RLS bounds and server-side price/rate-limit trigger on tet_preorders'
  );

  const tetSupaSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/services/tetSupabase.ts'), 'utf8');
  assert.ok(
    !tetSupaSrc.includes('uploadedToStorage: false'),
    'tetSupabase.ts must refuse Base64 DB fallback and require Storage upload'
  );

  const sidebarSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/components/layout/Sidebar.tsx'), 'utf8');
  assert.ok(sidebarSrc.includes("to: '/tet'"), 'Sidebar must include /tet navigation');

  const datTetHtml = fs.readFileSync(path.join(PROJECT_ROOT, 'dat-tet/index.html'), 'utf8');
  assert.ok(
    datTetHtml.includes('Đặt Đồ Tết 2027') &&
      datTetHtml.includes('tet-share-banner.png') &&
      datTetHtml.includes('og:title'),
    'dat-tet/index.html must include Tết OpenGraph metadata for Messenger/Zalo previews'
  );
  const viteCfg = fs.readFileSync(path.join(PROJECT_ROOT, 'vite.config.ts'), 'utf8');
  assert.ok(viteCfg.includes("dat-tet/index.html"), 'vite.config.ts must build dat-tet/index.html entry point');
  assert.ok(fs.existsSync(path.join(PROJECT_ROOT, 'public/tet-logo.png')), 'public/tet-logo.png must exist');
  assert.ok(fs.existsSync(path.join(PROJECT_ROOT, 'public/tet-share-banner.png')), 'public/tet-share-banner.png must exist');

  console.log('PASS Block 3: Route isolation, RLS security & navigation contracts verified.');
}

console.log('ALL ADR-0026 TESTS PASSED.');
