# Mexucxich Cuisine

A lightweight, cloud-first point-of-sale, debt ledger, and real-time multi-device synchronization system (with transient offline outbox) for Mexucxich Cuisine artisanal delicatessen and specialty foods.

## Language

**Cloud-First POS**:
An operational architecture where the remote cloud database is the single source of truth; opening or signing in on any browser downloads the authoritative catalog, customer directory, order history, and settings directly without local configuration or competing browser databases.
_Avoid_: Offline-first DB, local storage DB, Emergency Vault

**Offline Outbox**:
A minimal browser queue holding only uncommitted mutations created while the device lacks network connectivity, automatically flushed to the cloud upon reconnection.
_Avoid_: Secondary DB, vault snapshot, conflict backup

**Store Account**:
An authenticated operator credential (`mexucxich` Store Owner, `admin` System Admin, or staff) used to sign in and access store data across devices via Supabase Auth.
_Avoid_: User record, Customer

**Customer Combobox**:
A keyboard-navigable autocomplete input at the point-of-sale that filters customers in real time with Vietnamese diacritics insensitivity, phone search, ranked matching, and inline customer creation.
_Avoid_: Customer dropdown, customer select, customer picker

**Thermal Receipt**:
An 80mm (K80) monochrome receipt printed by thermal head for at-counter customers, delivery riders, and kitchen preparation.
_Avoid_: Invoice, bill, ticket, check

**Order Type**:
The fulfillment method of an order, either at-counter direct sale (`direct`) or delivery (`delivery`).
_Avoid_: Shipping type, order method, delivery mode

**Debt Ledger**:
A cumulative balance tracking uncollected receivables owed by a customer across multiple orders.
_Avoid_: Credit account, loan, tabs

**Atomic Stock Adjustment**:
A database-level stored procedure incrementing or decrementing product inventory by a delta value to prevent concurrent overwrite race conditions across devices.
_Avoid_: Absolute stock overwrite, stock sync

**Fractional Quantity**:
A non-integer quantity value (e.g. 0.5kg, 0.59kg) assigned to line items measured by weight or custom portions.
_Avoid_: Split quantity, sub-unit, partial piece

**Delivery Callout Header**:
An enlarged, high-contrast customer information block (Recipient Name, Phone, Delivery Address, Shipping Note) on the thermal receipt formatted for delivery driver readability while preserving compact itemized rows.
_Avoid_: Shipper note, driver box, large address banner

**Tết Pre-order**:
An advance seasonal food order placed by a public customer for scheduled fulfillment between `15 âm` and `27 âm` (Tết Đinh Mùi 2027), excluding shipping charges until confirmed directly via inbox.
_Avoid_: Cart checkout, Web payment, Deposit order

**Delivery Method**:
The selected handover option for a Tết Pre-order: Home Delivery (`delivery`), Self-Pickup at Đội Cấn (`pickup_doi_can`), or Self-Pickup at Long Biên (`pickup_long_bien`).
_Avoid_: Shipping tier, Address type

**Free-Ship Threshold**:
The minimum Tết Pre-order merchandise subtotal (2,000,000đ by default) at which delivery fee is waived, displayed live as a remaining-amount nudge on the customer bill.
_Avoid_: Discount limit, Promo cap

**Pre-order Edit Token**:
A per-order secret credential generated and retained in the submitting customer's browser that authorizes modifying a Tết Pre-order before the store pushes it into POS.
_Avoid_: Customer password, Session ID, Order pin

**CRM Customer Resolution**:
The staff-side matching workflow in POS that links an incoming Tết Pre-order to an existing Customer record (or creates a new one cleanly) so phone numbers and names do not trigger false duplicate alerts.
_Avoid_: Auto-merge, Public customer lookup

**K80 Bill Image**:
A monochrome 80mm-proportioned PNG bill downloaded by the customer after ordering so the shop can print it straight to a thermal printer upon receipt in chat.
_Avoid_: Screenshot, Promo flyer, PDF invoice
