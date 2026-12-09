-- Delivery Phase 2: Zomato Order History (.xlsx / .csv) storage
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS zomato_order_imports (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  sheet_name TEXT NOT NULL DEFAULT '',
  row_count INTEGER NOT NULL CHECK (row_count > 0),
  inserted_count INTEGER NOT NULL CHECK (inserted_count >= 0),
  updated_count INTEGER NOT NULL CHECK (updated_count >= 0),
  date_min DATE,
  date_max DATE,
  total_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS zomato_orders (
  order_id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL DEFAULT '',
  restaurant_name TEXT NOT NULL DEFAULT '',
  subzone TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  order_placed_at_raw TEXT NOT NULL,
  placed_at_ist TIMESTAMPTZ NOT NULL,
  business_date DATE NOT NULL,
  order_status TEXT NOT NULL DEFAULT '',
  delivery_mode TEXT NOT NULL DEFAULT '',
  distance TEXT NOT NULL DEFAULT '',
  items_in_order TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  discount_construct TEXT NOT NULL DEFAULT '',
  bill_subtotal_paise BIGINT NOT NULL DEFAULT 0 CHECK (bill_subtotal_paise >= 0),
  packaging_charges_paise BIGINT NOT NULL DEFAULT 0 CHECK (packaging_charges_paise >= 0),
  restaurant_discount_promo_paise BIGINT NOT NULL DEFAULT 0 CHECK (restaurant_discount_promo_paise >= 0),
  restaurant_discount_flat_paise BIGINT NOT NULL DEFAULT 0 CHECK (restaurant_discount_flat_paise >= 0),
  gold_discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (gold_discount_paise >= 0),
  brand_pack_discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (brand_pack_discount_paise >= 0),
  total_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  rating NUMERIC(3, 2),
  review TEXT NOT NULL DEFAULT '',
  cancellation_rejection_reason TEXT NOT NULL DEFAULT '',
  restaurant_compensation_paise BIGINT CHECK (restaurant_compensation_paise IS NULL OR restaurant_compensation_paise >= 0),
  restaurant_penalty_paise BIGINT CHECK (restaurant_penalty_paise IS NULL OR restaurant_penalty_paise >= 0),
  kpt_duration_minutes NUMERIC(8, 2),
  rider_wait_time_minutes NUMERIC(8, 2),
  order_ready_marked TEXT NOT NULL DEFAULT '',
  customer_complaint_tag TEXT NOT NULL DEFAULT '',
  customer_id TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  import_id TEXT REFERENCES zomato_order_imports(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_zomato_orders_business_date
  ON zomato_orders (business_date DESC, placed_at_ist DESC);

CREATE INDEX IF NOT EXISTS idx_zomato_orders_import_id
  ON zomato_orders (import_id);

CREATE INDEX IF NOT EXISTS idx_zomato_orders_status
  ON zomato_orders (order_status);

GRANT SELECT, INSERT, UPDATE ON TABLE zomato_order_imports TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE zomato_orders TO fillings_runtime;

ALTER TABLE zomato_order_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE zomato_orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE zomato_order_imports FROM anon, authenticated;
REVOKE ALL ON TABLE zomato_orders FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_zomato_order_imports_rw ON zomato_order_imports;
CREATE POLICY runtime_zomato_order_imports_rw
  ON zomato_order_imports FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_zomato_orders_rw ON zomato_orders;
CREATE POLICY runtime_zomato_orders_rw
  ON zomato_orders FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
