-- Counter Billing (sales/) schema for Fillings Cafe Web POS (Supabase Postgres)
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS sales_bills (
  id TEXT PRIMARY KEY,
  bill_number TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  business_date DATE NOT NULL,
  channel TEXT NOT NULL DEFAULT 'walk_in' CHECK (channel = 'walk_in'),
  customer_id TEXT,
  payment_tender TEXT NOT NULL CHECK (payment_tender IN ('cash', 'upi')),
  cash_received_paise BIGINT CHECK (cash_received_paise IS NULL OR cash_received_paise >= 0),
  change_paise BIGINT CHECK (change_paise IS NULL OR change_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'refunded')),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_bills_business_date ON sales_bills (business_date);

CREATE TABLE IF NOT EXISTS sales_bill_items (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL REFERENCES sales_bills(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL,
  size_id TEXT,
  item_name TEXT NOT NULL,
  size_label TEXT,
  addon_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  combo_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
  line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sales_bill_items_bill_id ON sales_bill_items (bill_id);

CREATE TABLE IF NOT EXISTS sales_refunds (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL UNIQUE REFERENCES sales_bills(id) ON DELETE RESTRICT,
  refund_amount_paise BIGINT NOT NULL CHECK (refund_amount_paise >= 0),
  refund_tender TEXT NOT NULL CHECK (refund_tender IN ('cash', 'upi')),
  reason TEXT NOT NULL,
  upi_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  refunded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales_daily_status (
  business_date DATE NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('walk_in', 'swiggy', 'zomato')),
  status TEXT NOT NULL CHECK (status IN ('open', 'closed', 'confirmed_zero')),
  closed_at TIMESTAMPTZ,
  PRIMARY KEY (business_date, channel)
);

-- Grants for restricted runtime role
GRANT SELECT, INSERT, UPDATE ON TABLE sales_bills TO fillings_runtime;
GRANT SELECT, INSERT ON TABLE sales_bill_items TO fillings_runtime;
GRANT SELECT, INSERT ON TABLE sales_refunds TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE sales_daily_status TO fillings_runtime;

-- Enable RLS and block public roles
ALTER TABLE sales_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_bill_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_daily_status ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE sales_bills FROM anon, authenticated;
REVOKE ALL ON TABLE sales_bill_items FROM anon, authenticated;
REVOKE ALL ON TABLE sales_refunds FROM anon, authenticated;
REVOKE ALL ON TABLE sales_daily_status FROM anon, authenticated;

-- Runtime RLS policies
DROP POLICY IF EXISTS runtime_sales_bills_rw ON sales_bills;
CREATE POLICY runtime_sales_bills_rw ON sales_bills FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_sales_bill_items_rw ON sales_bill_items;
CREATE POLICY runtime_sales_bill_items_rw ON sales_bill_items FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_sales_refunds_rw ON sales_refunds;
CREATE POLICY runtime_sales_refunds_rw ON sales_refunds FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_sales_daily_status_rw ON sales_daily_status;
CREATE POLICY runtime_sales_daily_status_rw ON sales_daily_status FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
