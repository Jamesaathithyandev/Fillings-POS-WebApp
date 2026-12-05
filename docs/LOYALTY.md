# Loyalty & Rewards · Ready for Owner Review

Implemented in `db/migrations/006_loyalty.sql`, `backend/modules/loyalty/`, and integrated into `sales/`, `customers/`, and `settings/`.

## Rules & Behaviour

- **Disabled by default**: Earning and redemption stay off (`is_enabled = FALSE`) until configured by the owner on `/settings`. Earning starts on `launch_date` (IST). Guest bills earn and redeem `0` points.
- **Same-transaction ledger & concurrency**: `loyalty_ledger` rows (`earn`, `redeem`, `refund_reverse_earn`, `refund_restore_redeem`) are written inside the same `BEGIN ... COMMIT` transaction as `sales_bills` / `sales_refunds` while locking the customer row (`FOR UPDATE`). `UNIQUE (bill_id, entry_type)` prevents duplicate awards on retry.
- **Full refund reversal**: Reverses points earned and restores points redeemed according to the original bill.
- **Negative-balance rule**: If a customer already spent the points earned on a bill and that bill is later refunded in full, reversing the earned points can bring their balance below zero (`< 0`). This prevents free-points abuse while keeping the ledger auditable; future earned points offset the negative balance before new redemptions are allowed.
