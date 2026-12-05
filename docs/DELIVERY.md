# Delivery Reports Phase 1 (Manual Daily Entry) · Ready for Owner Review

Implemented in `db/migrations/004_delivery.sql`, `backend/modules/delivery/`, `src/app/delivery/page.tsx`, `src/components/DeliveryClient.tsx`, and integrated into live `backend/modules/dashboard/service.ts`.

## Implemented Behaviour

- **Manual Daily Entry**: Records `business_date`, `platform` (`zomato` | `swiggy`), `status` (`recorded` | `confirmed_zero` | `closed`), `reported_sales_paise` (integer paise), optional `order_count`, and preserved `source_label` (e.g. `"Zomato Business Reports · Total sales"`).
- **One Record Per Platform & Date**: `UNIQUE (business_date, platform)` ensures editing replaces that day’s values without double-counting.
- **Platform Activation & Start Dates**: `delivery_platform_settings` defaults **Zomato active** and **Swiggy inactive** from the migration date. Inactive platforms, dates before `start_date`, and future dates are excluded from missing-report alerts.
- **Live Dashboard Integration**:
  - Recorded delivery amounts appear as **reported delivery sales** by channel.
  - When `order_count` is omitted (`NULL`), sales amounts still display while order-based metrics (`Order Count`, `Average Bill`) are marked partial or unavailable.
  - `Most Ordered Items` remains dependent on itemised sales (`sales_bill_items` for Walk-in).
- **Deferred**: File import (pending verified Swiggy/Zomato sample exports) and payout reconciliation remain queued.
