-- 0367: which version of our rules the entries of the connector directory were read under (ADR-0232).
--
-- Null or another version than the application's makes the next reading go through the whole registry again, once. The
-- entries stay and are brought over page by page, so the directory is never empty meanwhile.
--
-- Locks: ACCESS EXCLUSIVE on `connector_directory_reading`, which has one row, for the catalogue change alone; the
-- column has no default, so nothing is rewritten.
ALTER TABLE "connector_directory_reading" ADD COLUMN IF NOT EXISTS "listing_rules" smallint;
