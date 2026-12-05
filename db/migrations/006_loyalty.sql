-- Loyalty & Rewards schema for Fillings Cafe Web POS (Supabase Postgres)
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS loyalty_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  points_per_100_rupees INTEGER NOT NULL DEFAULT 5 CHECK (points_per_100_rupees >= 0),
  min_eligible_spend_paise BIGINT NOT NULL DEFAULT 10000 CHECK (min_eligible_spend_paise >= 0),
  redeem_paise_per_point BIGINT NOT NULL DEFAULT 100 CHECK (redeem_paise_per_point >= 0),
  min_redeem_points INTEGER NOT NULL DEFAULT 10 CHECK (min_redeem_points >= 1),
  launch_date DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Kolkata')::date),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO loyalty_settings (id, is_enabled)
VALUES (1, FALSE)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE sales_bills
  ADD COLUMN IF NOT EXISTS loyalty_points_redeemed INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_redeemed >= 0),
  ADD COLUMN IF NOT EXISTS loyalty_discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (loyalty_discount_paise >= 0);

CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  bill_id TEXT REFERENCES sales_bills(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('earn', 'redeem', 'refund_reverse_earn', 'refund_restore_redeem')),
  points_delta INTEGER NOT NULL,
  paise_value BIGINT NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bill_id, entry_type)
);

CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_customer ON loyalty_ledger (customer_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON TABLE loyalty_settings TO fillings_runtime;
GRANT SELECT, INSERT ON TABLE loyalty_ledger TO fillings_runtime;

ALTER TABLE loyalty_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE loyalty_settings FROM anon, authenticated;
REVOKE ALL ON TABLE loyalty_ledger FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_loyalty_settings_rw ON loyalty_settings;
CREATE POLICY runtime_loyalty_settings_rw ON loyalty_settings FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_loyalty_ledger_rw ON loyalty_ledger;
CREATE POLICY runtime_loyalty_ledger_rw ON loyalty_ledger FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
