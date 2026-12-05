-- Shared across all owner devices. Order and receipt amounts remain snapshots.
ALTER TABLE receipt_settings ADD COLUMN IF NOT EXISTS takeaway_options jsonb NOT NULL
  DEFAULT '[{"label":"Standard","paise":1000},{"label":"Large","paise":1500}]'::jsonb;
