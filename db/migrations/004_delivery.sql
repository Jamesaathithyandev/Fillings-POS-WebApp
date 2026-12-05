-- Delivery Reports Phase 1 (manual daily entry) schema for Fillings Cafe Web POS
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS delivery_platform_settings (
  platform TEXT PRIMARY KEY CHECK (platform IN ('zomato', 'swiggy')),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  start_date DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Kolkata')::date),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Zomato enabled by default; Swiggy inactive until owner activates it
INSERT INTO delivery_platform_settings (platform, is_active, start_date)
VALUES
  ('zomato', TRUE, (NOW() AT TIME ZONE 'Asia/Kolkata')::date),
  ('swiggy', FALSE, (NOW() AT TIME ZONE 'Asia/Kolkata')::date)
ON CONFLICT (platform) DO NOTHING;

CREATE TABLE IF NOT EXISTS delivery_daily_reports (
  id TEXT PRIMARY KEY,
  business_date DATE NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('zomato', 'swiggy')),
  status TEXT NOT NULL CHECK (status IN ('recorded', 'confirmed_zero', 'closed')),
  reported_sales_paise BIGINT CHECK (reported_sales_paise IS NULL OR reported_sales_paise >= 0),
  order_count INTEGER CHECK (order_count IS NULL OR order_count >= 0),
  source_label TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_date, platform)
);

CREATE INDEX IF NOT EXISTS idx_delivery_daily_reports_date
  ON delivery_daily_reports (business_date);

-- Grants for restricted runtime role
GRANT SELECT, INSERT, UPDATE ON TABLE delivery_platform_settings TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE delivery_daily_reports TO fillings_runtime;

-- Enable RLS and block public roles
ALTER TABLE delivery_platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_daily_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE delivery_platform_settings FROM anon, authenticated;
REVOKE ALL ON TABLE delivery_daily_reports FROM anon, authenticated;

-- Runtime RLS policies
DROP POLICY IF EXISTS runtime_delivery_platform_settings_rw ON delivery_platform_settings;
CREATE POLICY runtime_delivery_platform_settings_rw
  ON delivery_platform_settings FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_delivery_daily_reports_rw ON delivery_daily_reports;
CREATE POLICY runtime_delivery_daily_reports_rw
  ON delivery_daily_reports FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
