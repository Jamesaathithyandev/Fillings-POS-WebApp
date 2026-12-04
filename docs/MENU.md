# Menu Management · Ready for Owner Review

Implemented in `db/migrations/002_menu.sql`, `backend/modules/menu/`, `src/app/menu/page.tsx`, and `src/components/MenuClient.tsx`.

## Pricing & Future Counter Billing Snapshot Contract

- **Integer paise**: All prices are stored as integer paise (`BIGINT`). Blank Swiggy/Zomato prices are stored as `NULL` (unset), while explicit `₹0` is stored as `0`.
- **Size override**: `effectiveWalkInPaise = size.walkInPricePaise`; for Swiggy/Zomato, `size.<channel>_price_paise ?? item.<channel>_price_paise`.
- **Billing snapshot requirement (`sales/` — queued)**: When Counter Billing creates a bill line, it must copy and freeze:
  - `menu_items.id`, `menu_items.name`, `menu_items.item_type`
  - `menu_item_sizes.id`, `menu_item_sizes.label` (if sized)
  - `menu_addons.id`, `menu_addons.name`, `menu_addons.price_paise` (for selected add-ons)
  - Resolved unit `price_paise` and `menu_combo_components` snapshot (if combo)
  so later menu edits, price changes, or archiving never alter historical bills.

## Availability, Combos & Manual Partner Reminders

- **Effective availability** is computed on read from `availability_mode` (`in_stock`, `sold_out_indefinite`, `sold_out_until`) against current time (`sold_out_until` entered in IST and stored as `TIMESTAMPTZ`), so timed sellouts expire without a cron job.
- **Availability events**: Every transition writes to `menu_availability_events` (`previous_mode`, `new_mode`, `sold_out_until`, `changed_at`) for future sold-out reporting.
- **Combos**: Self-references and circular dependencies are rejected by DFS before saving. A combo is marked unavailable whenever any required component is archived or unavailable.
- **Partner reminders**: Shown only for channels where the item has a price or alias (`Swiggy` / `Zomato`). Updates to Swiggy and Zomato partner apps remain manual.

## Private Photo Storage & Cleanup

- Photos are uploaded through `POST /api/menu/items/:id/photo` (authenticated owner only) to a private Supabase Storage bucket (`SUPABASE_MENU_BUCKET`, default `menu-photos`) after validating MIME type (`image/jpeg`, `image/png`, `image/webp`) and size (`<= 5 MB`), and tracked in `storage_objects`.
- If recording `storage_objects` or updating `menu_items.photo_storage_id` fails, the newly uploaded Storage object is deleted immediately and the previous `photo_storage_id` stays intact.
- **Orphaned photo cleanup**: Replacing an item's photo leaves the prior `storage_objects` row in place for historical/audit safety until an owner-approved retention/cleanup job is introduced.

## Rollout & Migration

`db/migrations/002_menu.sql` is delivered separately from app startup and **has not been applied automatically**; run `npm run migrate` with `DIRECT_URL` against your target database before using `/menu`.
