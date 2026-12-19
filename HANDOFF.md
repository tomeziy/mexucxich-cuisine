# Mexucxich Cuisine — Session Handoff

## Project & Deployment Snapshot
- **Repository:** `projects/MexucxichCuisine` (branch `main`, HEAD `50ce663` pushed to `origin/main`)
- **Live Storefront:** https://tomeziy.github.io/mexucxich-cuisine/dat-tet/ (verified `HTTP 200` via GitHub Actions Pages deploy run `50227295418`)
- **Verification State:**
  - All `21/21` test suites under `scripts/test_*.js` passing (`npm run build` / `tsc --noEmit && vite build` also passing cleanly).
  - Secret scan across `src/` and `dist/assets/` clean.

## Key References (Not Duplicated Here)
- **Domain Glossary:** [GLOSSARY.md](./GLOSSARY.md)
- **Architecture Decisions:**
  - [ADR-0026: Public Tết 2027 Pre-Order Storefront & POS Integration](./docs/adr/0026-tet-2027-public-preorder-storefront-and-pos-integration.md)
  - [ADR-0027: Tết 2027 Storefront UX, Edit/Cancel Bill, K80 Image & CRM Customer Resolution](./docs/adr/0027-tet-2027-storefront-ux-edit-bill-k80-image-and-crm-linking.md)
- **Database Schema & RPC Definitions (4 synchronized copies):**
  - [supabase_schema.sql](./supabase_schema.sql)
  - [docs/supabase_schema.sql](./docs/supabase_schema.sql)
  - [src/services/tetSupabase.ts](./src/services/tetSupabase.ts) (`TET_SCHEMA_UPGRADE_SQL`)
  - [src/services/supabase.ts](./src/services/supabase.ts) (`SCHEMA_UPGRADE_SQL`)
- **Recent Commits on `main`:**
  - `316aa9e` — Dedicated static OpenGraph entry `/dat-tet/`, Tết 2027 logo & share banner.
  - `426fa9a` — ADR-0027 implementation (removed storefront payment/VietQR step & dish descriptions, STT #11 price update, inline `1B` multi-variant controls, decimal `Kg` stepper, `2,000,000đ` free-ship nudge, Đội Cấn / Long Biên self-pickup, client-side Canvas 2D K80 PNG bill download, token-verified customer edit bill, POS CRM customer resolution via `CustomerCombobox`, daily Lunar customer/order summary, 1-tap dish photo upload, dynamic categories).
  - `50ce663` — Customer draft bill clear, token-verified Cloud soft-cancellation (`cancel_tet_preorder_by_token`), and local history delete.

## Immediate Next Steps / Pending Operator Actions
1. **Run One-Time SQL Upgrade in Supabase Dashboard SQL Editor:**
   - Paste [supabase_schema.sql](./supabase_schema.sql) (or click **"Copy SQL nâng cấp Tết"** in POS `/tet`) and execute it once so `tet_preorders` gets columns `delivery_method`, `edit_token`, `linked_customer_id` and creates `SECURITY DEFINER` RPCs `update_tet_preorder_by_token` and `cancel_tet_preorder_by_token`.
   - Note: `submitPublicTetPreorder` automatically falls back to legacy columns before migration, whereas post-submit Edit Bill and Cloud Cancel Bill require the two RPCs to be executed.
2. **Sync Cloud Menu Cleanup (if `tet_menu_items` was seeded earlier):**
   - Open POS `/tet` -> Tab **Menu & Cài đặt** -> click **"Đồng bộ Menu (Xóa mô tả & Sửa giá Chim quay)"** to clear legacy descriptions and apply STT `#11` (`160k / 170k`) while preserving uploaded dish photos and custom dishes.
3. **End-to-End Live Smoke Test on Mobile:**
   - On `/dat-tet/`: select multi-flavor Pizza variants + fractional kg item (`Bò Aukobe` / `Lườn ngỗng`), switch between home delivery and self-pickup, submit bill, test **"Tải ảnh Bill"**, **"Chỉnh sửa đơn"**, **"Hủy đơn này"**, and delete from local history.
   - On POS `/tet`: verify CRM match badge & `CustomerCombobox` linking, optional `phone2`/`extraAddresses` append, push-to-POS K80 printing, and confirm zero Customer Sentinel duplicate warnings.

## Guardrails & Architectural Invariants
- **Public Route Isolation:** `TetOrderPage` (`/dat-tet/` and `#/dat-tet`) must remain outside `StoreProvider` using a stateless anon client (`persistSession: false`). Never expose the POS CRM `customers` table to public storefront routes.
- **Least-Privilege & Safe Mutation Boundaries:** Keep `tet_preorders` anon grants to `INSERT` only (never `SELECT` or `DELETE`), and enforce server-side price recalculation + status locks (`status IN ('new', 'confirmed') AND linked_pos_order_id IS NULL`) inside `update_tet_preorder_by_token` and `cancel_tet_preorder_by_token`.
- **Storage-Only Dish Photos:** Always compress client-side and upload to the `tet-menu-images` Storage bucket; never persist Base64 image URLs inside Postgres columns.
- **Schema Parity & Pre-Migration Resilience:** Always keep all 4 SQL schema definitions synchronized and run the full `scripts/test_*.js` suite after any change.
- **Clean Repo Discipline:** Never commit plaintext credentials, API keys, or personal contact data in source files, build artifacts, or documentation.

## Suggested Skills for the Next Session
Call the `Skill` tool (or `read_file` on their `SKILL.md`) as needed:
- `domain-modeling` — when adding/changing domain concepts in `GLOSSARY.md` or authoring a new ADR.
- `grilling` — when clarifying open storefront or POS workflow trade-offs with the owner before coding.
- `diagnosing-bugs` — if live Supabase RPCs, RLS policies, or mobile Safari/Messenger WebView rendering show issues.
- `tdd` — when expanding `scripts/test_*.js` coverage for new business rules.
- `code-review` — for auditing future feature batches against repo standards and security invariants.
