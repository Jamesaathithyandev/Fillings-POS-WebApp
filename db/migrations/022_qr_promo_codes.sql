-- Promo Codes on QR Checkout & Ad Campaign Attribution in Growth
-- Allows guests to enter campaign discount codes in /order, links Meta campaign codes to Ads online attribution,
-- and tracks walk-in & revenue contribution per promo code in Growth.

DO $$
DECLARE
  con_name text;
BEGIN
  FOR con_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'qr_discount_rules'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%trigger_type%'
  LOOP
    EXECUTE format('ALTER TABLE qr_discount_rules DROP CONSTRAINT %I', con_name);
  END LOOP;
END $$;

ALTER TABLE qr_discount_rules
  ADD CONSTRAINT qr_discount_rules_trigger_type_check
    CHECK (trigger_type IN ('first_visit', 'discovery_source', 'campaign', 'promo_code')),
  ADD COLUMN IF NOT EXISTS attribution_channel TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS linked_campaign_id TEXT REFERENCES ad_campaigns(id) ON DELETE SET NULL;
