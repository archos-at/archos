-- Reverse 0383. ORDER: roll the frontend back first; the newer build reads and writes these columns.
--
-- Lossy: a computer whose IT stopped its telemetry counts as sending all of it
-- until the connector syncs with a build that knows the column again.
ALTER TABLE "cad_devices" DROP CONSTRAINT IF EXISTS "cad_devices_telemetry_known";
ALTER TABLE "cad_devices" DROP COLUMN IF EXISTS "cad_language";
ALTER TABLE "cad_devices" DROP COLUMN IF EXISTS "addon_version";
ALTER TABLE "cad_devices" DROP COLUMN IF EXISTS "telemetry";
