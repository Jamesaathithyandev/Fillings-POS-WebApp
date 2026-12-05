# Counter Billing (`sales/`) · Ready for Owner Review

Implemented in `db/migrations/003_sales.sql`, `db/migrations/010_sales_counter_v2.sql`, `backend/modules/sales/`, `src/app/sales/page.tsx`, `src/components/SalesClient.tsx`, and integrated into live `backend/modules/dashboard/service.ts`, `backend/modules/customers/service.ts`, and `backend/modules/loyalty/service.ts`.

## Implemented Behaviour

- **Single-Screen Counter Workflow**: Left searchable menu with category filters and sold-out indicators; right persistent Current Order (and mobile sticky cart bar). Plain items add in 1 tap; items with sizes or add-ons open a compact modifier picker (`size`, `add-ons`, `quantity`, `prepNote`). Lines with different modifiers or `prepNote` stay separate and can be edited in place.
- **Order Type, Discounts & Packaging**: Supports **Dine-in** and **Takeaway** (optional takeaway packaging charge) plus flat-rupee (`₹`) or percentage (`%`) bill discounts. Server calculates in integer paise in explicit order: item subtotal − bill discount (capped at item subtotal) + takeaway packaging − loyalty redemption = payable total, while preserving historical bills.
- **Inline Customer Linking**: Guest checkout by default. Typing a 10-digit Indian mobile number autofills returning customers (showing last visit and loyalty balance) or lets the owner enter a name and optional collapsed address/notes to create and link the profile inside the same checkout transaction (`ON CONFLICT (phone_normalized) DO NOTHING` + `FOR UPDATE`). Typing a different name for an existing number returns `409 CUSTOMER_PHONE_CONFLICT` with a one-click **Use Existing** option. Private notes stay off receipts.
- **Held Orders & Revalidation**: Owners can **Hold** an active order (`sales_held_orders`) and **Resume** it later with live Menu price and availability revalidation, identifying any changed or unavailable lines. Completing a held order removes the held record in the same transaction.
- **Snapshots, Idempotency & History Search**: `sales_bills` + `sales_bill_items` are saved in one transaction with frozen `item_name`, `size_label`, `addon_snapshot`, `combo_snapshot`, `prep_note`, `unit_price_paise`, and `line_total_paise`. `idempotency_key` + `request_hash` ensures same-key retries return the saved bill (`200`) while same-key different checkouts are rejected (`409`). Bill History searches by bill number, customer name, or phone.
- **Full Refunds**: Preserves the original `sales_bills` and receipt, records `sales_refunds` (`refund_amount_paise`, `refund_tender`, `reason`, `refunded_at`) separately, reverses/restores loyalty points atomically, prevents repeat refunds, and requires manual UPI confirmation when refund tender is `upi`.
- **Thermal Receipt**: **Pay** saves and offers the receipt; **Pay & Print** saves before opening the print dialog; `@media print` formats cleanly for 80 mm and fits 58 mm (`max-width: 54mm`). Saved bills can be reprinted without charging again.
- **Live Dashboard Integration**:
  - **Net Sales** = paid bills minus full refunds (`status = 'paid'`).
  - **Order Count** = non-refunded paid bills; **Average Bill** = `Net Sales / Order Count` (`—` when `0`).
  - **Cash/UPI Split**, **Peak Hours (IST)**, and **Most Ordered Items** (`SUM(quantity)` units vs `COUNT(DISTINCT bill_id)` orders) exclude refunded bills and work even when `inventory/` recipe costs are unavailable.
  - Missing `delivery/` channels keep `Partial coverage` while recorded walk-in sales remain visible.
  - `sales_daily_status` (`open`, `closed`, `confirmed_zero`) is independent of sales totals.
