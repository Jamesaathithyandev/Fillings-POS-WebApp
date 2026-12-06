-- Ad ROI Tracker schema for Fillings Cafe Web POS (Supabase Postgres)
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('meta', 'google', 'swiggy', 'zomato')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  spend_paise BIGINT NOT NULL CHECK (spend_paise > 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_dates ON ad_campaigns (start_date, end_date);

CREATE TABLE IF NOT EXISTS ad_roi_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  gross_margin_pct NUMERIC(5,2) NOT NULL DEFAULT 35 CHECK (gross_margin_pct > 0 AND gross_margin_pct <= 100),
  carryover_days INTEGER NOT NULL DEFAULT 3 CHECK (carryover_days >= 0 AND carryover_days <= 14),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO ad_roi_settings (id, gross_margin_pct, carryover_days)
VALUES (1, 35, 3)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE sales_bills
  ADD COLUMN IF NOT EXISTS customer_source TEXT
    CHECK (customer_source IS NULL OR customer_source IN ('dine_in', 'swiggy', 'zomato', 'other'));

-- Grants for restricted runtime role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ad_campaigns TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE ad_roi_settings TO fillings_runtime;

-- Enable RLS and block public roles
ALTER TABLE ad_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE ad_roi_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE ad_campaigns, ad_roi_settings FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_ad_campaigns_rw ON ad_campaigns;
CREATE POLICY runtime_ad_campaigns_rw ON ad_campaigns FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_ad_roi_settings_rw ON ad_roi_settings;
CREATE POLICY runtime_ad_roi_settings_rw ON ad_roi_settings FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
