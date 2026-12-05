-- Expenses register schema for Fillings Cafe Web POS (Supabase Postgres)
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  business_date DATE NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('rent', 'utilities', 'wages', 'ingredients', 'packaging', 'ad_spend', 'other')
  ),
  amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi', 'bank_transfer', 'card')),
  vendor TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_voided BOOLEAN NOT NULL DEFAULT FALSE,
  void_reason TEXT NOT NULL DEFAULT '',
  replaces_expense_id TEXT REFERENCES expenses(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (business_date DESC);

GRANT SELECT, INSERT, UPDATE ON TABLE expenses TO fillings_runtime;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE expenses FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_expenses_rw ON expenses;
CREATE POLICY runtime_expenses_rw ON expenses FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
