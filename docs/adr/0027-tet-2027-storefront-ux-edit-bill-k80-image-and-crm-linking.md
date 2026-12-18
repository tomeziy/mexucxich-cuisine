# ADR-0027: Tết 2027 Storefront UX, Edit Bill, K80 Bill Image & CRM Customer Resolution

## Status
Accepted — Implementing (2026-12-18)

## Context
Following live rollout of the Tết 2027 Pre-order storefront (ADR-0026), owner Hoàng Minh Hằng reported five concrete operational friction points and feature requests:
1. Choosing one option on multi-variant items (especially 4-flavor Pizza) blocked quick simultaneous selection of the other flavors because variants were isolated inside a single-selection modal.
2. Customers need to review & edit their own bill after submission, download the bill as an image ready for direct thermal printing, see a live 2,000,000đ free-ship progress nudge without a storefront VietQR payment gate, choose area-only self-pickup at Đội Cấn or Long Biên, and enter fractional weights (e.g., `0.5`, `1.2` kg) for Bò Aukobe and Lườn ngỗng.
3. All synthetic dish descriptions must be removed (preserving weight/packaging specs only), STT `#11 Chim câu quay sơ` updated to `160,000đ / 170,000đ`, categories made dynamic, dish photos uploadable in 1 tap on mobile, and daily summaries must report exact customer/order counts per Lunar date.
4. Most critically, pushing a public Tết Pre-order into POS caused Customer Sentinel duplicate/discrepancy warnings when the customer typed an alternate name or secondary phone on the public link.

## Decisions
1. **Inline Multi-Variant Controls Inside Cards (Option 1B):**
   - Preserve the 79 STT catalog while rendering every variant row directly inside its dish card with independent `- / qty / +` buttons so customers can mix multiple Pizza flavors or pack sizes in consecutive 1-tap actions.
2. **Customer Edit & Cancel Bill via Browser Edit Token & Guarded RPC (Option 2A):**
   - Generate a client-side `editToken` per submitted `TetPreorder` (stored in the customer's browser order history) and expose `SECURITY DEFINER` Postgres RPCs `update_tet_preorder_by_token` and `cancel_tet_preorder_by_token` that recalculate authoritative prices and permit updates or soft-cancellation (`status = 'cancelled'`) only while `status IN ('new', 'confirmed')` and `linked_pos_order_id IS NULL`; customers can also clear draft carts (`Xóa hết`) and remove cancelled entries from local browser history. Owner Hằng can also edit any non-cancelled Tết Pre-order directly in POS `/tet`.
3. **Monochrome K80 Thermal-Ready PNG Bill Image (Option 3A):**
   - Render a 576px high-contrast white-background / black-ink Canvas 2D PNG bill (`src/utils/tetBillImage.ts`) mirroring `ThermalReceipt` layout (with self-pickup / delivery address callout, decimal quantities, subtotal, and Free-Ship Threshold note), zero external dependencies, downloadable or long-press savable on iOS/Messenger WebViews.
4. **POS-Side Smart CRM Customer Resolution (Option 4A):**
   - Keep the 3,090-customer CRM directory completely hidden from the public storefront. Inside POS `/tet`, `resolveTetPreorderCustomer` automatically links exact `phone` / `phone2` matches, warns on tone-clean `possible_name` matches, embeds `CustomerCombobox` for 1-click re-linking, offers explicit opt-in checkboxes to append new `phone2` / `extraAddresses`, and anchors `Order.customerName` to `linkedCustomer.name` so Customer Sentinel never emits false duplicate or discrepancy warnings.
5. **No Public Payment Step, Clean Catalog & Dynamic Operations (Option 5.1 + 5.2):**
   - Remove the payment preference selector and VietQR section on the public link; remove `description` from seed data and customer UI; expose 1-tap thumbnail upload to `tet-menu-images`; and provide self-pickup choices showing area labels only (`Tự qua lấy tại Đội Cấn`, `Tự qua lấy tại Long Biên`) with pickup schedule finalized privately via inbox.
