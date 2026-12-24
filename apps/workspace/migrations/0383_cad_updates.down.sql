-- Reverse 0383. ORDER: roll the frontend back first; the newer build reads and writes these tables and the column.
DROP FUNCTION IF EXISTS cad_office_device_updates(boolean);
DROP TABLE IF EXISTS "cad_device_updates";
ALTER TABLE "cad_devices" DROP COLUMN IF EXISTS "updates_by";
DROP TABLE IF EXISTS "cad_release_versions";
