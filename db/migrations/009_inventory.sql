-- Inventory & Recipe Costs schema for Fillings Cafe Web POS (Supabase Postgres)

CREATE TABLE IF NOT EXISTS inventory_ingredients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  purchase_unit TEXT NOT NULL,
  stock_unit TEXT NOT NULL,
  conversion_factor NUMERIC(12,4) NOT NULL CHECK (conversion_factor > 0),
  cost_per_stock_unit_paise NUMERIC(12,4) NOT NULL DEFAULT 0 CHECK (cost_per_stock_unit_paise >= 0),
  current_stock_qty NUMERIC(12,3) NOT NULL DEFAULT 0,
  low_stock_threshold NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id TEXT PRIMARY KEY,
  ingredient_id TEXT NOT NULL REFERENCES inventory_ingredients(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase', 'usage', 'wastage', 'correction')),
  quantity_delta NUMERIC(12,3) NOT NULL,
  total_cost_paise BIGINT CHECK (total_cost_paise IS NULL OR total_cost_paise >= 0),
  business_date DATE NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_item_recipes (
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  ingredient_id TEXT NOT NULL REFERENCES inventory_ingredients(id) ON DELETE RESTRICT,
  quantity_per_serving NUMERIC(12,3) NOT NULL CHECK (quantity_per_serving > 0),
  PRIMARY KEY (menu_item_id, ingredient_id)
);

GRANT SELECT, INSERT, UPDATE ON TABLE inventory_ingredients TO fillings_runtime;
GRANT SELECT, INSERT ON TABLE inventory_movements TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_item_recipes TO fillings_runtime;

ALTER TABLE inventory_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_item_recipes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE inventory_ingredients FROM anon, authenticated;
REVOKE ALL ON TABLE inventory_movements FROM anon, authenticated;
REVOKE ALL ON TABLE menu_item_recipes FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_inventory_ingredients_rw ON inventory_ingredients;
CREATE POLICY runtime_inventory_ingredients_rw ON inventory_ingredients FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_inventory_movements_rw ON inventory_movements;
CREATE POLICY runtime_inventory_movements_rw ON inventory_movements FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_item_recipes_rw ON menu_item_recipes;
CREATE POLICY runtime_menu_item_recipes_rw ON menu_item_recipes FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
