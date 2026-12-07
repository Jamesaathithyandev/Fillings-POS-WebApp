-- Stage 2: QR Menu, Rich Combos, Choice Slots, Dietary/Badges & Today's Offers schema
-- Run via DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

ALTER TABLE menu_categories
  ADD COLUMN IF NOT EXISTS subtitle TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE menu_items
  ADD COLUMN IF NOT EXISTS photo_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS dietary TEXT NOT NULL DEFAULT 'veg'
    CHECK (dietary IN ('veg', 'egg', 'non_veg')),
  ADD COLUMN IF NOT EXISTS show_on_qr BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS is_new BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_special BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_recommended BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_combo_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_combo_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS menu_combo_slots (
  id TEXT PRIMARY KEY,
  combo_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS menu_combo_slot_choices (
  id TEXT PRIMARY KEY,
  slot_id TEXT NOT NULL REFERENCES menu_combo_slots(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  extra_paise BIGINT NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (slot_id, item_id)
);

CREATE TABLE IF NOT EXISTS menu_offers (
  id TEXT PRIMARY KEY,
  headline TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  photo_storage_id TEXT REFERENCES storage_objects(id) ON DELETE SET NULL,
  photo_url TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL CHECK (discount_type IN ('fixed_price', 'percent', 'flat')),
  discount_value BIGINT NOT NULL CHECK (discount_value >= 0),
  terms_text TEXT NOT NULL DEFAULT '',
  start_date DATE,
  end_date DATE CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  start_time_ist TIME,
  end_time_ist TIME,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  is_paused BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_offer_targets (
  offer_id TEXT NOT NULL REFERENCES menu_offers(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  PRIMARY KEY (offer_id, item_id)
);

-- Grants for restricted runtime role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_combo_slots TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_combo_slot_choices TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_offers TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_offer_targets TO fillings_runtime;

ALTER TABLE menu_combo_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_combo_slot_choices ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_offer_targets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE menu_combo_slots, menu_combo_slot_choices, menu_offers, menu_offer_targets FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_menu_combo_slots_rw ON menu_combo_slots;
CREATE POLICY runtime_menu_combo_slots_rw ON menu_combo_slots FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_combo_slot_choices_rw ON menu_combo_slot_choices;
CREATE POLICY runtime_menu_combo_slot_choices_rw ON menu_combo_slot_choices FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_offers_rw ON menu_offers;
CREATE POLICY runtime_menu_offers_rw ON menu_offers FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_offer_targets_rw ON menu_offer_targets;
CREATE POLICY runtime_menu_offer_targets_rw ON menu_offer_targets FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
