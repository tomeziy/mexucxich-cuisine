# ADR-0026: Public Tết 2027 Pre-Order Storefront & POS Integration

## Status
Accepted — Implemented (2026-12-16)

## Context
Owner Hằng requested a public ordering link (replacing Google Form) where customers can browse all **79 Tết 2027 dishes** with photos, descriptions, variants, packaging units, and delivery scheduling (`15 âm` through `27 âm`, no `30 âm` in 2027), automatically generating a complete itemized **Bill + VietQR** upon selection and allowing Hằng to manage orders, aggregate kitchen production totals per day, and push preorders into the main POS with 1-click K80 printing.

## Decisions
1. **Isolated Public Route (`#/dat-tet`) Outside `StoreProvider`:**
   - `TetOrderPage` lives outside `StoreProvider` in `src/App.tsx` and uses a stateless anonymous client (`persistSession: false`) so customers never hit the POS login gate or load private POS tables (`customers`, `orders`, `products`, `debt_payments`).
2. **Least-Privilege RLS on Dedicated Tết Tables:**
   - `tet_config`: `anon` has `SELECT` only.
   - `tet_menu_items`: `anon` has `SELECT` only (`is_active = true`).
   - `tet_preorders`: `anon` has `INSERT` only (`status = 'new' and deposit_paid = false and linked_pos_order_id is null`) — customers cannot list other customers' orders.
   - All `tet_*` tables grant full access to `authenticated` (Hằng + Admin).
3. **Full 79-Item PDF Menu Seed + Verified 2027 Lunar-to-Solar Calendar:**
   - Seeded in `src/data/tetMenu2027.ts` covering STT 1–79 across 6 categories, with variant pricing (`Bánh chưng +30K`, `Hành phi 200/300g`, `Heo xé 200/500g`, `Pizza 4 vị`) and verified Lunar-to-Solar dates (`15 âm = 22/01/2027` through `27 âm = 03/02/2027`).
4. **POS Order Aggregation & 1-Click Push-to-POS:**
   - Staff access `/tet` (`TetAdminPage.tsx`) inside `<Layout />` to manage orders, aggregate Kitchen Production by lunar delivery date (`aggregateKitchenSummaryByDate`), upload/compress dish photos into `tet-menu-images` (with JPEG data-URL fallback), toggle price tiers (`preorder` vs `tet`), export `.xlsx`, and convert any `TetPreorder` into a POS `Order` + open `ReceiptModal` for K80 printing.
