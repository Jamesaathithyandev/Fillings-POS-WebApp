-- Stage 3: Digital Waiter roles/allergens, Daily Pairing Rules & Picks, Festive Calendar
-- Run via DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

ALTER TABLE menu_items
  ADD COLUMN IF NOT EXISTS allergens JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS pair_role TEXT NOT NULL DEFAULT 'main'
    CHECK (pair_role IN ('main', 'drink', 'side', 'dessert', 'shareable', 'other'));

CREATE TABLE IF NOT EXISTS menu_daily_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slot_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
  discount_type TEXT NOT NULL DEFAULT 'none'
    CHECK (discount_type IN ('none', 'percent', 'flat')),
  discount_value BIGINT NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  auto_publish BOOLEAN NOT NULL DEFAULT FALSE,
  excluded_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_daily_picks (
  id TEXT PRIMARY KEY,
  rule_id TEXT REFERENCES menu_daily_rules(id) ON DELETE SET NULL,
  business_date DATE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  components_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  selling_price_paise BIGINT NOT NULL CHECK (selling_price_paise >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'dismissed')),
  is_manual_edited BOOLEAN NOT NULL DEFAULT FALSE,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  featured_in_offers BOOLEAN NOT NULL DEFAULT FALSE,
  offer_terms TEXT NOT NULL DEFAULT 'Today Only · Daily Pick',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_menu_daily_picks_date ON menu_daily_picks (business_date, status);

CREATE TABLE IF NOT EXISTS menu_festive_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  banner_headline TEXT NOT NULL,
  banner_subtitle TEXT NOT NULL DEFAULT '',
  mascot_greeting TEXT NOT NULL DEFAULT '',
  offer_terms TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  start_time_ist TIME,
  end_time_ist TIME,
  priority INTEGER NOT NULL DEFAULT 10,
  featured_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  discount_type TEXT NOT NULL DEFAULT 'none'
    CHECK (discount_type IN ('none', 'fixed_price', 'percent', 'flat')),
  discount_value BIGINT NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  is_paused BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_daily_rules TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_daily_picks TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_festive_events TO fillings_runtime;

ALTER TABLE menu_daily_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_daily_picks ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_festive_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE menu_daily_rules, menu_daily_picks, menu_festive_events FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_menu_daily_rules_rw ON menu_daily_rules;
CREATE POLICY runtime_menu_daily_rules_rw ON menu_daily_rules FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_daily_picks_rw ON menu_daily_picks;
CREATE POLICY runtime_menu_daily_picks_rw ON menu_daily_picks FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS runtime_menu_festive_events_rw ON menu_festive_events;
CREATE POLICY runtime_menu_festive_events_rw ON menu_festive_events FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
