# Counter Billing (`sales/`) · Ready for Owner Review

Implemented in `db/migrations/003_sales.sql`, `backend/modules/sales/`, `src/app/sales/page.tsx`, `src/components/SalesClient.tsx`, and integrated into live `backend/modules/dashboard/service.ts`.

## Implemented Behaviour

- **Checkout & Pricing**: Guest checkout by default (customer lookup shown as queued until `customers/` is built). Reuses Menu’s effective availability and size-override pricing. Server computes payable total in integer paise and rejects stale carts (`CART_STALE`) if Menu price or availability changed while the cart was open.
- **Snapshots & Idempotency**: `sales_bills` + `sales_bill_items` are saved in one transaction with frozen `item_name`, `size_label`, `addon_snapshot`, `combo_snapshot`, `unit_price_paise`, and `line_total_paise`. `idempotency_key` + `request_hash` ensures same-key retries return the saved bill (`200`) while same-key different checkouts are rejected (`409`).
- **Full Refunds**: Preserves the original `sales_bills` and receipt, records `sales_refunds` (`refund_amount_paise`, `refund_tender`, `reason`, `refunded_at`) separately, prevents repeat refunds, and requires manual UPI confirmation when refund tender is `upi`.
- **Thermal Receipt**: Payment saves before opening the print dialog; `@media print` formats cleanly for 80 mm and fits 58 mm (`max-width: 54mm`). Saved bills can be reprinted without charging again.
- **Live Dashboard Integration**:
  - **Net Sales** = paid bills minus full refunds (`status = 'paid'`).
  - **Order Count** = non-refunded paid bills; **Average Bill** = `Net Sales / Order Count` (`—` when `0`).
  - **Cash/UPI Split**, **Peak Hours (IST)**, and **Most Ordered Items** (`SUM(quantity)` units vs `COUNT(DISTINCT bill_id)` orders) exclude refunded bills and work even when `inventory/` recipe costs are unavailable.
  - Missing `delivery/` channels keep `Partial coverage` while recorded walk-in sales remain visible.
  - `sales_daily_status` (`open`, `closed`, `confirmed_zero`) is independent of sales totals.
