-- Customers Phase 1 schema for Fillings Cafe Web POS (Supabase Postgres)
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone_display TEXT NOT NULL,
  phone_normalized TEXT NOT NULL UNIQUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_bills_customer_id
  ON sales_bills (customer_id);

-- Check for unresolved non-null customer_id values before adding foreign key
DO $$
DECLARE
  unresolved_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO unresolved_count
  FROM sales_bills b
  WHERE b.customer_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.id = b.customer_id);

  IF unresolved_count > 0 THEN
    RAISE EXCEPTION 'Cannot add fk_sales_bills_customer_id: % sales_bills row(s) have unresolved non-null customer_id', unresolved_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_bills_customer_id'
  ) THEN
    ALTER TABLE sales_bills
      ADD CONSTRAINT fk_sales_bills_customer_id
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL;
  END IF;
END
$$;

-- Grants for restricted runtime role
GRANT SELECT, INSERT, UPDATE ON TABLE customers TO fillings_runtime;

-- Enable RLS and block public roles
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE customers FROM anon, authenticated;

-- Runtime RLS policy
DROP POLICY IF EXISTS runtime_customers_rw ON customers;
CREATE POLICY runtime_customers_rw
  ON customers FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
