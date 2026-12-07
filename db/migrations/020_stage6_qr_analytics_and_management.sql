-- Stage 6: QR Code Management, Ordering Hours/Pause Settings,
-- Privacy-Safe Menu/Mascot Telemetry, and Growth Analytics Attribution.

CREATE TABLE IF NOT EXISTS qr_ordering_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_base_url TEXT NOT NULL DEFAULT '',
  public_url_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  pause_new_orders BOOLEAN NOT NULL DEFAULT FALSE,
  pause_reason TEXT NOT NULL DEFAULT '',
  allow_additions_when_paused BOOLEAN NOT NULL DEFAULT TRUE,
  weekly_hours JSONB NOT NULL,
  special_closures JSONB NOT NULL DEFAULT '[]'::jsonb,
  tracking_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE qr_ordering_settings TO fillings_runtime;
ALTER TABLE qr_ordering_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE qr_ordering_settings FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_qr_ordering_settings_rw ON qr_ordering_settings;
CREATE POLICY runtime_qr_ordering_settings_rw
  ON qr_ordering_settings FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

INSERT INTO qr_ordering_settings (
  id, public_base_url, public_url_confirmed, pause_new_orders, pause_reason,
  allow_additions_when_paused, weekly_hours, special_closures
) VALUES (
  1,
  '',
  FALSE,
  FALSE,
  '',
  TRUE,
  '[
    {"day":1,"label":"Monday","isOpen":true,"openTime":"08:30","closeTime":"22:30"},
    {"day":2,"label":"Tuesday","isOpen":true,"openTime":"08:30","closeTime":"22:30"},
    {"day":3,"label":"Wednesday","isOpen":true,"openTime":"08:30","closeTime":"22:30"},
    {"day":4,"label":"Thursday","isOpen":true,"openTime":"08:30","closeTime":"22:30"},
    {"day":5,"label":"Friday","isOpen":true,"openTime":"08:30","closeTime":"22:30"},
    {"day":6,"label":"Saturday","isOpen":true,"openTime":"08:30","closeTime":"22:30"},
    {"day":0,"label":"Sunday","isOpen":true,"openTime":"08:30","closeTime":"22:30"}
  ]'::jsonb,
  '[]'::jsonb
) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS qr_codes (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('general', 'table', 'campaign')),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  table_label TEXT,
  linked_campaign_id TEXT REFERENCES ad_campaigns(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'replaced')),
  replaced_by_id TEXT REFERENCES qr_codes(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qr_codes_kind_status ON qr_codes (kind, status);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE qr_codes TO fillings_runtime;
ALTER TABLE qr_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE qr_codes FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_qr_codes_rw ON qr_codes;
CREATE POLICY runtime_qr_codes_rw
  ON qr_codes FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

INSERT INTO qr_codes (id, kind, code, name, table_label, status, notes)
VALUES
  ('qr-general-main', 'general', 'main', 'General Cafe Menu QR', NULL, 'active', 'Default general ordering menu'),
  ('qr-table-1', 'table', '1', 'Table 1', 'Table 1', 'active', ''),
  ('qr-table-2', 'table', '2', 'Table 2', 'Table 2', 'active', ''),
  ('qr-table-3', 'table', '3', 'Table 3', 'Table 3', 'active', ''),
  ('qr-table-4', 'table', '4', 'Table 4', 'Table 4', 'active', 'Starter phone testing table card')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS qr_telemetry_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'menu_visit',
      'suggestion_shown',
      'suggestion_accepted',
      'suggestion_dismissed',
      'suggestion_undone'
    )
  ),
  dedup_key TEXT NOT NULL,
  business_date DATE NOT NULL,
  entry_type TEXT NOT NULL DEFAULT 'general' CHECK (entry_type IN ('general', 'table', 'campaign')),
  code_value TEXT,
  suggestion_kind TEXT,
  suggestion_key TEXT,
  target_item_id TEXT,
  target_item_name TEXT,
  original_unit_price_paise INTEGER NOT NULL DEFAULT 0,
  extra_paid_per_unit_paise INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_type, dedup_key)
);

CREATE INDEX IF NOT EXISTS idx_qr_telemetry_date ON qr_telemetry_events (business_date, event_type);
CREATE INDEX IF NOT EXISTS idx_qr_telemetry_session ON qr_telemetry_events (session_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE qr_telemetry_events TO fillings_runtime;
ALTER TABLE qr_telemetry_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE qr_telemetry_events FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_qr_telemetry_events_rw ON qr_telemetry_events;
CREATE POLICY runtime_qr_telemetry_events_rw
  ON qr_telemetry_events FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);

ALTER TABLE sales_held_orders
  ADD COLUMN IF NOT EXISTS qr_session_id TEXT;

ALTER TABLE sales_bills
  ADD COLUMN IF NOT EXISTS qr_session_id TEXT,
  ADD COLUMN IF NOT EXISTS telemetry_tracked BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE sales_bill_items
  ADD COLUMN IF NOT EXISTS offer_id TEXT,
  ADD COLUMN IF NOT EXISTS offer_headline TEXT,
  ADD COLUMN IF NOT EXISTS mascot_meta JSONB;
