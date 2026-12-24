-- 0366: what a connected service says about using its tools, in its own words.
--
-- Locks: ACCESS EXCLUSIVE on `connector_accounts` for the catalogue change
-- alone; the column has no default, so no row is rewritten.
ALTER TABLE "connector_accounts" ADD COLUMN IF NOT EXISTS "instructions" text;
