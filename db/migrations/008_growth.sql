-- Growth budgets & manual attribution schema for Fillings Cafe Web POS (Supabase Postgres)
-- Actual ad spend comes from expenses (category = 'ad_spend') so spend is counted once.

CREATE TABLE IF NOT EXISTS growth_campaigns (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  platform TEXT NOT NULL CHECK (platform IN ('swiggy', 'zomato', 'walk_in', 'other')),
  campaign_name TEXT NOT NULL,
  planned_budget_paise BIGINT NOT NULL CHECK (planned_budget_paise >= 0),
  manual_attributed_orders INTEGER CHECK (manual_attributed_orders IS NULL OR manual_attributed_orders >= 0),
  manual_attributed_sales_paise BIGINT CHECK (manual_attributed_sales_paise IS NULL OR manual_attributed_sales_paise >= 0),
  attribution_source TEXT NOT NULL DEFAULT '',
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE ON TABLE growth_campaigns TO fillings_runtime;
ALTER TABLE growth_campaigns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE growth_campaigns FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_growth_campaigns_rw ON growth_campaigns;
CREATE POLICY runtime_growth_campaigns_rw ON growth_campaigns FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
