-- Stage 5: Direct QR-to-Counter integration, Staff-approved QR Discount Rules,
-- Private Guest Order Sessions, KOT Delta Tracking, and Paid Bill Insight Carryover.

CREATE TABLE IF NOT EXISTS qr_discount_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('first_visit', 'discovery_source', 'campaign')),
  trigger_value TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'flat')),
  discount_value INTEGER NOT NULL CHECK (discount_value >= 0),
  min_spend_paise INTEGER NOT NULL DEFAULT 0 CHECK (min_spend_paise >= 0),
  max_saving_paise INTEGER CHECK (max_saving_paise IS NULL OR max_saving_paise >= 0),
  expires_date DATE,
  allow_with_menu_deals BOOLEAN NOT NULL DEFAULT TRUE,
  max_redemptions_per_customer INTEGER CHECK (max_redemptions_per_customer IS NULL OR max_redemptions_per_customer >= 1),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE qr_discount_rules TO fillings_runtime;
ALTER TABLE qr_discount_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE qr_discount_rules FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_qr_discount_rules_rw ON qr_discount_rules;
CREATE POLICY runtime_qr_discount_rules_rw
  ON qr_discount_rules FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

INSERT INTO qr_discount_rules (
  id, name, trigger_type, trigger_value, discount_type, discount_value,
  min_spend_paise, max_saving_paise, allow_with_menu_deals, is_active, sort_order
) VALUES
  (
    'disc-first-visit',
    'First Visit Welcome (10% off)',
    'first_visit',
    '',
    'percent',
    10,
    15000,
    10000,
    TRUE,
    TRUE,
    1
  ),
  (
    'disc-meta-ads',
    'Meta Ads Visitor Offer (₹40 off)',
    'discovery_source',
    'src-meta-ad',
    'flat',
    4000,
    20000,
    4000,
    TRUE,
    TRUE,
    2
  )
ON CONFLICT (id) DO NOTHING;

ALTER TABLE sales_held_orders
  ADD COLUMN IF NOT EXISTS order_source TEXT NOT NULL DEFAULT 'counter'
    CHECK (order_source IN ('counter', 'qr')),
  ADD COLUMN IF NOT EXISTS order_number TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS guest_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS kitchen_status TEXT NOT NULL DEFAULT 'placed'
    CHECK (kitchen_status IN ('placed', 'preparing', 'ready', 'cancelled')),
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS guest_insight JSONB,
  ADD COLUMN IF NOT EXISTS approved_customer_discount JSONB,
  ADD COLUMN IF NOT EXISTS kot_printed_lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS kot_print_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS has_unprinted_changes BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS last_guest_activity_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_guest_note TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_held_orders_idempotency
  ON sales_held_orders (idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE sales_bills
  ADD COLUMN IF NOT EXISTS order_source TEXT NOT NULL DEFAULT 'counter'
    CHECK (order_source IN ('counter', 'qr')),
  ADD COLUMN IF NOT EXISTS regular_subtotal_paise BIGINT,
  ADD COLUMN IF NOT EXISTS guest_insight JSONB,
  ADD COLUMN IF NOT EXISTS approved_customer_discount JSONB;

ALTER TABLE sales_bill_items
  ADD COLUMN IF NOT EXISTS regular_unit_price_paise BIGINT;
