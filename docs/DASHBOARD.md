# Dashboard brief · ready for owner review

Dashboard is implemented on the approved **TypeScript + Next.js + Express + SQLite** modular monolith stack (`app/modules/dashboard/`, `src/app/page.tsx`, `src/components/DashboardClient.tsx`).

## Implemented behaviour

- **Live mode (default)**: Reads `var/fillings.sqlite` via `app/modules/dashboard/service.ts` and shows explicit unavailable / missing-report states for metrics whose upstream modules are still queued.
- **Preview mode (read-only toggle)**: In-memory fixture (`app/modules/dashboard/preview.ts`) kept strictly outside `var/fillings.sqlite`, with a persistent top banner and `PREVIEW` state indicators.
- **Metric rules**:
  - Recorded sales remain visible when another channel report is missing (`Partial coverage` label identifying the missing channel).
  - Confirmed zero-sales days show `₹0` sales and `0` orders, with Average Bill shown as `—`; closed days and missing reports remain distinct.
  - Item rankings count units (`SUM(qty)`) separately from distinct orders (`COUNT(DISTINCT bill)`).
  - Walk-in customer rankings count distinct cafe business dates (`visitDays`) separately from linked bills (`linkedBills`).

## Real-data dependencies still pending upstream modules

| Dashboard area | Pending upstream module(s) |
| --- | --- |
| Walk-in sales, Cash/UPI tender split, peak hours, daily close | `sales/` |
| Swiggy/Zomato daily uploads, confirmed zero/closed days, settlement diffs | `delivery/` |
| Itemised bill rankings & sold-out timestamps | `sales/`, `menu/`, `delivery/` |
| Named walk-in customer rankings, linked-bill coverage, 30-day repeat & loyalty stamps | `customers/`, `loyalty/` |
| Recipe/ingredient COGS & estimated item margins | `inventory/` |
| Posted monthly expenses, shared overhead, operating profit | `expenses/` |
| Ad budget vs actual spend & attributed orders | `growth/`, `expenses/` |
