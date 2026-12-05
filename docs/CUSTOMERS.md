# Customers Phase 1 · Ready for Owner Review

Implemented in `db/migrations/005_customers.sql`, `backend/modules/customers/`, `src/app/customers/page.tsx`, `src/components/CustomersClient.tsx`, Counter Billing lookup/quick-add (`src/components/SalesClient.tsx`), and Live Dashboard walk-in analytics (`backend/modules/dashboard/service.ts`).

## Implemented Behaviour

- **Phone Normalization & Uniqueness**: Server normalizes Indian mobile numbers (`+91`, `0`, spaces, dashes) into a 10-digit `phone_normalized` with a `UNIQUE` constraint. Quick-add returns `409 DUPLICATE_PHONE` with the existing profile so checkout offers **Link Existing** without overwriting its name/details.
- **Checkout & Idempotency**: Guest checkout remains default. `customerId` is validated inside the checkout transaction and included in `request_hash` so retries cannot link a saved bill to a different customer.
- **Purchase History & Refunds**: Customer history shows all linked bills including `refunded` bills with status. Spend, visit days, linked-bill coverage, and repeat cohorts count only eligible (`status = 'paid'`) bills.
- **Live Dashboard Walk-in Metrics**:
  - `visitDays = COUNT(DISTINCT business_date)` and `linkedBills = COUNT(DISTINCT id)` (two paid bills on one IST business date = 2 bills, 1 visit day).
  - First vs returning visits use each customer’s full eligible history.
  - 30-day repeat cohort includes only customers whose full 30-day window has elapsed (`first_date <= businessDate - 30 days`) and counts a return on a separate business date within 30 days.
- **Deferred**: Loyalty points, rewards, and promotional messaging remain queued.
