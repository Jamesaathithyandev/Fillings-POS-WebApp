# Delivery Reports & Platform Order Imports · Ready for Owner Review

Implemented in `db/migrations/004_delivery.sql`, `db/migrations/024_delivery_zomato_orders.sql`, `backend/modules/delivery/`, `src/app/delivery/`, `src/components/DeliveryClient.tsx`, `src/components/ZomatoDeliveryClient.tsx`, and `src/components/SwiggyDeliveryClient.tsx`, integrated with live `backend/modules/dashboard/service.ts` and `backend/modules/reports/service.ts`.

## Implemented Behaviour

- **Coverage Overview (`/delivery`)**: Daily matrix across Zomato and Swiggy with manual daily entry (`recorded`, `confirmed_zero`, `closed`), platform activation/start dates, and direct sub-navigation to `/delivery/zomato` and `/delivery/swiggy`.
- **Zomato Order History Page (`/delivery/zomato`)**:
  - Dedicated Zomato `.xlsx` (via `read-excel-file`) and `.csv` upload & preview parser preserving all **30 exact Zomato columns** (`Restaurant ID`, `Restaurant name`, `Subzone`, `City`, `Order ID`, `Order Placed At`, `Order Status`, `Delivery`, `Distance`, `Items in order`, `Instructions`, `Discount construct`, `Bill subtotal`, `Packaging charges`, `Restaurant discount (Promo)`, `Restaurant discount (Flat offs, Freebies & others)`, `Gold discount`, `Brand pack discount`, `Total`, `Rating`, `Review`, `Cancellation / Rejection reason`, `Restaurant compensation (Cancellation)`, `Restaurant penalty (Rejection)`, `KPT duration (minutes)`, `Rider wait time (minutes)`, `Order Ready Marked`, `Customer complaint tag`, `Customer ID`, `Customer Phone`) plus IST `business_date` and `placed_at_ist`.
  - Safe upserts keyed by `order_id` in `zomato_orders`, batch receipts in `zomato_order_imports`, and automatic per-date daily total/order-count sync into `delivery_daily_reports` (`source_label = 'Zomato Order History Upload'`).
- **Swiggy Orders Page (`/delivery/swiggy`)**:
  - Dedicated Swiggy activation/start-date and daily coverage workspace with an explicit unavailable state for Swiggy Excel/CSV import until a verified Swiggy sample file is supplied.
- **Deferred**: Swiggy order-history file mapping (pending verified Swiggy export sample) and Zomato/Swiggy payout settlement reconciliation (pending real settlement statements).
