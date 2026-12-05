-- Counter Billing V2 schema: dine-in/takeaway, packaging, discounts, prep notes, held orders, optional customer address
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';

ALTER TABLE sales_bills
  ADD COLUMN IF NOT EXISTS order_type TEXT NOT NULL DEFAULT 'dine_in'
    CHECK (order_type IN ('dine_in', 'takeaway')),
  ADD COLUMN IF NOT EXISTS subtotal_paise BIGINT,
  ADD COLUMN IF NOT EXISTS discount_type TEXT NOT NULL DEFAULT 'flat'
    CHECK (discount_type IN ('flat', 'percent')),
  ADD COLUMN IF NOT EXISTS discount_input NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  ADD COLUMN IF NOT EXISTS packaging_charge_paise BIGINT NOT NULL DEFAULT 0 CHECK (packaging_charge_paise >= 0);

ALTER TABLE sales_bill_items
  ADD COLUMN IF NOT EXISTS prep_note TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS sales_held_orders (
  id TEXT PRIMARY KEY,
  ticket_label TEXT NOT NULL,
  business_date DATE NOT NULL,
  order_type TEXT NOT NULL DEFAULT 'dine_in' CHECK (order_type IN ('dine_in', 'takeaway')),
  packaging_charge_paise BIGINT NOT NULL DEFAULT 0 CHECK (packaging_charge_paise >= 0),
  discount_type TEXT NOT NULL DEFAULT 'flat' CHECK (discount_type IN ('flat', 'percent')),
  discount_input NUMERIC(12,2) NOT NULL DEFAULT 0,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_draft JSONB NOT NULL DEFAULT '{}'::jsonb,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_total_paise BIGINT NOT NULL DEFAULT 0 CHECK (estimated_total_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_held_orders_date ON sales_held_orders (business_date, updated_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE sales_held_orders TO fillings_runtime;
ALTER TABLE sales_held_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE sales_held_orders FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_sales_held_orders_rw ON sales_held_orders;
CREATE POLICY runtime_sales_held_orders_rw
  ON sales_held_orders FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
