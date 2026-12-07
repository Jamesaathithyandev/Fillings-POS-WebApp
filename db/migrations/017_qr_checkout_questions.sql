-- Stage 4: QR Checkout Questions & Discovery Source Settings
-- Keeps stable source IDs so renaming or archiving an option preserves historical grouping.

CREATE TABLE IF NOT EXISTS qr_checkout_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  intro_copy TEXT NOT NULL DEFAULT 'How did you find us? Two quick answers help us improve Fillings.',
  questions_order JSONB NOT NULL DEFAULT '["discovery", "first_visit"]'::jsonb,
  discovery_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  discovery_prompt TEXT NOT NULL DEFAULT 'How did you first hear about Fillings?',
  first_visit_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  first_visit_prompt TEXT NOT NULL DEFAULT 'Is this your first visit to Fillings?',
  discovery_options JSONB NOT NULL DEFAULT '[
    {"id":"src-google-maps","label":"Google Maps","sortOrder":1,"isArchived":false},
    {"id":"src-google-search","label":"Google Search","sortOrder":2,"isArchived":false},
    {"id":"src-meta-ad","label":"Instagram or Facebook ad","sortOrder":3,"isArchived":false},
    {"id":"src-instagram-reel","label":"Instagram post or Reel","sortOrder":4,"isArchived":false},
    {"id":"src-friend-family","label":"Friend or family","sortOrder":5,"isArchived":false},
    {"id":"src-walk-past","label":"Walked past the cafe","sortOrder":6,"isArchived":false},
    {"id":"src-local-event","label":"Local event or promotion","sortOrder":7,"isArchived":false},
    {"id":"src-other","label":"Other","sortOrder":8,"isArchived":false,"requiresOtherText":true}
  ]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO qr_checkout_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON TABLE qr_checkout_settings TO fillings_runtime;
ALTER TABLE qr_checkout_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE qr_checkout_settings FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_qr_checkout_settings_rw ON qr_checkout_settings;
CREATE POLICY runtime_qr_checkout_settings_rw
  ON qr_checkout_settings FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
