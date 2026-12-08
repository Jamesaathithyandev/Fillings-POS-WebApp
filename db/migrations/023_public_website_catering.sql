-- Catering & Group Event Enquiries stored separately from POS operations
-- Run via DIRECT_URL (npm run migrate) when convenient; /api/catering also falls back cleanly to WhatsApp handoff.

CREATE TABLE IF NOT EXISTS catering_inquiries (
  id TEXT PRIMARY KEY,
  contact_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  event_date TEXT NOT NULL DEFAULT '',
  guest_count INTEGER CHECK (guest_count IS NULL OR guest_count > 0),
  event_type TEXT NOT NULL DEFAULT 'general',
  dietary_preference TEXT NOT NULL DEFAULT 'veg_and_non_veg',
  location_area TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE ON TABLE catering_inquiries TO fillings_runtime;
ALTER TABLE catering_inquiries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE catering_inquiries FROM anon, authenticated;

DROP POLICY IF EXISTS runtime_catering_inquiries_rw ON catering_inquiries;
CREATE POLICY runtime_catering_inquiries_rw
  ON catering_inquiries FOR ALL TO fillings_runtime USING (true) WITH CHECK (true);
