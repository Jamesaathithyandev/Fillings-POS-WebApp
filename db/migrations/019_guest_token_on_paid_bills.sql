-- Stage 5 addendum: copy private guest_token_hash and regular subtotal onto closed paid bills
-- so a guest can still privately view their Closed / Paid receipt after Pay & close without
-- allowing any other guest at the same table to inspect it.

ALTER TABLE sales_bills
  ADD COLUMN IF NOT EXISTS guest_token_hash TEXT;
