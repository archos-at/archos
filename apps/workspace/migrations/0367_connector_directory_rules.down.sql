-- Reverse 0367. Nothing is lost: the entries stay as they were read last.
ALTER TABLE "connector_directory_reading" DROP COLUMN IF EXISTS "listing_rules";
