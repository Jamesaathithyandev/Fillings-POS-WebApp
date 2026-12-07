-- Demo Mode runtime state tracking & safe isolated purge helper
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS app_runtime_flags (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE ON TABLE app_runtime_flags TO fillings_runtime;
ALTER TABLE app_runtime_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_runtime_flags FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_app_runtime_flags_rw ON app_runtime_flags;
CREATE POLICY runtime_app_runtime_flags_rw
  ON app_runtime_flags FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

-- Partial index for fast QR alert polling on sales_held_orders
CREATE INDEX IF NOT EXISTS idx_sales_held_orders_qr_active
  ON sales_held_orders (order_source, kitchen_status, updated_at)
  WHERE order_source = 'qr';

-- Safe purge of strictly tagged demo records without touching real cafe data
CREATE OR REPLACE FUNCTION public.purge_demo_data()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM qr_telemetry_events
  WHERE id LIKE 'demo-%'
     OR session_id LIKE 'demo-%'
     OR code_value LIKE 'demo-%';

  DELETE FROM loyalty_ledger
  WHERE id LIKE 'demo-%'
     OR customer_id LIKE 'demo-%'
     OR customer_id LIKE 'cust-demo-%'
     OR bill_id LIKE 'demo-%'
     OR bill_id LIKE 'bill-demo-%'
     OR bill_id LIKE 'hold-demo-%';

  DELETE FROM sales_refunds
  WHERE id LIKE 'demo-%'
     OR bill_id LIKE 'demo-%'
     OR bill_id LIKE 'bill-demo-%'
     OR bill_id LIKE 'hold-demo-%';

  DELETE FROM sales_bill_items
  WHERE bill_id LIKE 'demo-%'
     OR bill_id LIKE 'bill-demo-%'
     OR bill_id LIKE 'hold-demo-%';

  DELETE FROM sales_bills
  WHERE id LIKE 'demo-%'
     OR id LIKE 'bill-demo-%'
     OR id LIKE 'hold-demo-%';

  DELETE FROM sales_held_orders
  WHERE id LIKE 'demo-%'
     OR id LIKE 'hold-demo-%';

  DELETE FROM customers
  WHERE id LIKE 'demo-%'
     OR id LIKE 'cust-demo-%';

  DELETE FROM delivery_daily_reports
  WHERE id LIKE 'demo-%'
     OR notes LIKE '[Demo]%';

  DELETE FROM growth_expense_links
  WHERE expense_id LIKE 'demo-%'
     OR campaign_id LIKE 'demo-%';

  UPDATE expenses
  SET replaces_expense_id = NULL
  WHERE id LIKE 'demo-%'
     OR replaces_expense_id LIKE 'demo-%';

  DELETE FROM expenses
  WHERE id LIKE 'demo-%';

  DELETE FROM expense_monthly_imports emi
  WHERE emi.filename LIKE '[Demo]%'
    AND NOT EXISTS (
      SELECT 1 FROM expenses e WHERE e.import_month = emi.month
    );

  DELETE FROM growth_campaigns
  WHERE id LIKE 'demo-%';

  DELETE FROM inventory_movements
  WHERE id LIKE 'demo-%'
     OR ingredient_id LIKE 'demo-%';

  DELETE FROM menu_item_recipes
  WHERE menu_item_id LIKE 'demo-%'
     OR ingredient_id LIKE 'demo-%';

  DELETE FROM inventory_ingredients
  WHERE id LIKE 'demo-%';

  UPDATE qr_codes
  SET replaced_by_id = NULL
  WHERE replaced_by_id LIKE 'demo-%';

  DELETE FROM qr_codes
  WHERE id LIKE 'demo-%';

  DELETE FROM ad_campaigns
  WHERE id LIKE 'demo-%';

  DELETE FROM qr_discount_rules
  WHERE id LIKE 'demo-%';

  DELETE FROM menu_daily_picks
  WHERE id LIKE 'demo-%';

  DELETE FROM menu_daily_rules
  WHERE id LIKE 'demo-%';

  DELETE FROM menu_festive_events
  WHERE id LIKE 'demo-%';

  DELETE FROM menu_offer_targets
  WHERE offer_id LIKE 'demo-%'
     OR item_id LIKE 'demo-%';

  DELETE FROM menu_offers
  WHERE id LIKE 'demo-%';

  DELETE FROM menu_combo_slot_choices
  WHERE item_id LIKE 'demo-%'
     OR slot_id IN (SELECT id FROM menu_combo_slots WHERE combo_item_id LIKE 'demo-%');

  DELETE FROM menu_combo_slots
  WHERE combo_item_id LIKE 'demo-%';

  DELETE FROM menu_combo_components
  WHERE combo_item_id LIKE 'demo-%'
     OR component_item_id LIKE 'demo-%';

  DELETE FROM menu_item_addons WHERE item_id LIKE 'demo-%' OR addon_id LIKE 'demo-%';
  DELETE FROM menu_item_sizes WHERE item_id LIKE 'demo-%';
  DELETE FROM menu_availability_events WHERE item_id LIKE 'demo-%';

  DELETE FROM menu_items
  WHERE id LIKE 'demo-%';

  DELETE FROM menu_addons
  WHERE id LIKE 'demo-%';

  DELETE FROM menu_categories
  WHERE id LIKE 'demo-%';

  DELETE FROM sales_daily_status s
  WHERE NOT EXISTS (SELECT 1 FROM sales_bills b WHERE b.business_date = s.business_date)
    AND NOT EXISTS (SELECT 1 FROM sales_held_orders h WHERE h.business_date = s.business_date);
END;
$$;

REVOKE ALL ON FUNCTION public.purge_demo_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_demo_data() TO fillings_runtime;
