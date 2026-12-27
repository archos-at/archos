-- 0383: what a computer's IT allows it to tell, and the versions it runs (ADR-0230).
--
-- `telemetry`: the machine policy's setting (contracts/cad-machine-policy.json) as
-- the connector last sent it. Everything the workspace records about the
-- computer keeps to it: `errors` keeps failures only, `off` nothing.
-- `addon_version`, `cad_language`: from the computer's report, so a failure and
-- a call say which add-on and which language of the program they ran in.
--
-- ## RLS
--
-- Columns of `cad_devices`, which stays the person's own.
--
-- Locks: ACCESS EXCLUSIVE for the catalog update; the constant default writes no rows.
ALTER TABLE "cad_devices" ADD COLUMN IF NOT EXISTS "telemetry" text DEFAULT 'on' NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_devices" ADD COLUMN IF NOT EXISTS "addon_version" text;
--> statement-breakpoint
ALTER TABLE "cad_devices" ADD COLUMN IF NOT EXISTS "cad_language" text;
--> statement-breakpoint
ALTER TABLE "cad_devices" DROP CONSTRAINT IF EXISTS "cad_devices_telemetry_known";
--> statement-breakpoint
ALTER TABLE "cad_devices" ADD CONSTRAINT "cad_devices_telemetry_known" CHECK ("telemetry" IN ('on', 'errors', 'off'));
