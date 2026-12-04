-- Menu Management schema for Fillings Cafe Web POS (Supabase Postgres)
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS menu_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES menu_categories(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  item_type TEXT NOT NULL CHECK (item_type IN ('standard', 'combo')),
  walk_in_price_paise BIGINT NOT NULL CHECK (walk_in_price_paise >= 0),
  swiggy_price_paise BIGINT CHECK (swiggy_price_paise IS NULL OR swiggy_price_paise >= 0),
  zomato_price_paise BIGINT CHECK (zomato_price_paise IS NULL OR zomato_price_paise >= 0),
  swiggy_alias TEXT NOT NULL DEFAULT '',
  zomato_alias TEXT NOT NULL DEFAULT '',
  photo_storage_id TEXT REFERENCES storage_objects(id),
  availability_mode TEXT NOT NULL DEFAULT 'in_stock'
    CHECK (availability_mode IN ('in_stock', 'sold_out_indefinite', 'sold_out_until')),
  sold_out_at TIMESTAMPTZ,
  sold_out_until TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_item_sizes (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  walk_in_price_paise BIGINT NOT NULL CHECK (walk_in_price_paise >= 0),
  swiggy_price_paise BIGINT CHECK (swiggy_price_paise IS NULL OR swiggy_price_paise >= 0),
  zomato_price_paise BIGINT CHECK (zomato_price_paise IS NULL OR zomato_price_paise >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS menu_addons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_paise BIGINT NOT NULL CHECK (price_paise >= 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_item_addons (
  item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  addon_id TEXT NOT NULL REFERENCES menu_addons(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, addon_id)
);

CREATE TABLE IF NOT EXISTS menu_combo_components (
  combo_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  component_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (combo_item_id, component_item_id),
  CHECK (combo_item_id <> component_item_id)
);

CREATE TABLE IF NOT EXISTS menu_availability_events (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  previous_mode TEXT NOT NULL,
  new_mode TEXT NOT NULL,
  sold_out_until TIMESTAMPTZ,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Grants for restricted runtime role
GRANT SELECT, INSERT, UPDATE ON TABLE menu_categories TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE menu_items TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_item_sizes TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE menu_addons TO fillings_runtime;
GRANT SELECT, INSERT, DELETE ON TABLE menu_item_addons TO fillings_runtime;
GRANT SELECT, INSERT, DELETE ON TABLE menu_combo_components TO fillings_runtime;
GRANT SELECT, INSERT ON TABLE menu_availability_events TO fillings_runtime;
GRANT INSERT, DELETE ON TABLE storage_objects TO fillings_runtime;

-- Enable RLS and block public roles
ALTER TABLE menu_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_item_sizes ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_item_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_combo_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_availability_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE menu_categories FROM anon, authenticated;
REVOKE ALL ON TABLE menu_items FROM anon, authenticated;
REVOKE ALL ON TABLE menu_item_sizes FROM anon, authenticated;
REVOKE ALL ON TABLE menu_addons FROM anon, authenticated;
REVOKE ALL ON TABLE menu_item_addons FROM anon, authenticated;
REVOKE ALL ON TABLE menu_combo_components FROM anon, authenticated;
REVOKE ALL ON TABLE menu_availability_events FROM anon, authenticated;

-- Runtime RLS policies
DROP POLICY IF EXISTS runtime_menu_categories_rw ON menu_categories;
CREATE POLICY runtime_menu_categories_rw ON menu_categories FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_items_rw ON menu_items;
CREATE POLICY runtime_menu_items_rw ON menu_items FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_item_sizes_rw ON menu_item_sizes;
CREATE POLICY runtime_menu_item_sizes_rw ON menu_item_sizes FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_addons_rw ON menu_addons;
CREATE POLICY runtime_menu_addons_rw ON menu_addons FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_item_addons_rw ON menu_item_addons;
CREATE POLICY runtime_menu_item_addons_rw ON menu_item_addons FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_combo_components_rw ON menu_combo_components;
CREATE POLICY runtime_menu_combo_components_rw ON menu_combo_components FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_availability_events_rw ON menu_availability_events;
CREATE POLICY runtime_menu_availability_events_rw ON menu_availability_events FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_storage_objects_insert ON storage_objects;
CREATE POLICY runtime_storage_objects_insert ON storage_objects FOR INSERT TO fillings_runtime WITH CHECK (true);

DROP POLICY IF EXISTS runtime_storage_objects_delete ON storage_objects;
CREATE POLICY runtime_storage_objects_delete ON storage_objects FOR DELETE TO fillings_runtime USING (true);
