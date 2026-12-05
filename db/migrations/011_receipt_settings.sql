-- Receipt Design System settings for Fillings Cafe Web POS (Supabase Postgres)
-- Run via privileged DIRECT_URL (npm run migrate), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS receipt_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  store_name TEXT NOT NULL DEFAULT 'Fillings Cafe',
  header_tagline TEXT NOT NULL DEFAULT '',
  address_line_1 TEXT NOT NULL DEFAULT '',
  address_line_2 TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  tax_label TEXT NOT NULL DEFAULT '',
  header_alignment TEXT NOT NULL DEFAULT 'center' CHECK (header_alignment IN ('center', 'left')),
  paper_width TEXT NOT NULL DEFAULT '80mm' CHECK (paper_width IN ('58mm', '80mm')),
  divider_style TEXT NOT NULL DEFAULT 'dashed' CHECK (divider_style IN ('dashed', 'solid')),
  show_order_type BOOLEAN NOT NULL DEFAULT TRUE,
  show_bill_meta BOOLEAN NOT NULL DEFAULT TRUE,
  show_customer BOOLEAN NOT NULL DEFAULT TRUE,
  show_item_modifiers BOOLEAN NOT NULL DEFAULT TRUE,
  show_prep_notes BOOLEAN NOT NULL DEFAULT TRUE,
  show_price_breakdown BOOLEAN NOT NULL DEFAULT TRUE,
  show_loyalty_summary BOOLEAN NOT NULL DEFAULT TRUE,
  show_payment_details BOOLEAN NOT NULL DEFAULT TRUE,
  footer_heading TEXT NOT NULL DEFAULT 'Thank you for visiting Fillings Cafe!',
  footer_note TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO receipt_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON TABLE receipt_settings TO fillings_runtime;
ALTER TABLE receipt_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE receipt_settings FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_receipt_settings_rw ON receipt_settings;
CREATE POLICY runtime_receipt_settings_rw
  ON receipt_settings FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
