CREATE TABLE IF NOT EXISTS expense_monthly_imports (
  month text PRIMARY KEY CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  filename text NOT NULL,
  sheet text NOT NULL,
  row_count integer NOT NULL CHECK (row_count > 0),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS import_month text REFERENCES expense_monthly_imports(month);
ALTER TABLE growth_campaigns ADD COLUMN IF NOT EXISTS strategy jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE TABLE IF NOT EXISTS growth_expense_links (
  expense_id text PRIMARY KEY REFERENCES expenses(id),
  campaign_id text NOT NULL REFERENCES growth_campaigns(id)
);
GRANT SELECT, INSERT ON expense_monthly_imports TO fillings_runtime;
GRANT SELECT, INSERT, DELETE ON growth_expense_links TO fillings_runtime;
ALTER TABLE expense_monthly_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_expense_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON expense_monthly_imports, growth_expense_links FROM anon, authenticated;
DROP POLICY IF EXISTS runtime_expense_imports ON expense_monthly_imports;
CREATE POLICY runtime_expense_imports ON expense_monthly_imports FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS runtime_growth_links ON growth_expense_links;
CREATE POLICY runtime_growth_links ON growth_expense_links FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
