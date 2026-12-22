-- Reverse 0358. ORDER: roll the frontend back first; the newer build reads
-- these tables whenever a person opens a project with a CAD program connected.
--
-- Lossy: every connected machine has to be connected again, and the record of
-- what was changed in the offices' models is gone.
DROP TABLE IF EXISTS "cad_checks";
--> statement-breakpoint
DROP TABLE IF EXISTS "cad_changes";
--> statement-breakpoint
DROP TABLE IF EXISTS "cad_calls";
--> statement-breakpoint
DROP TABLE IF EXISTS "cad_project_links";
--> statement-breakpoint
DROP TABLE IF EXISTS "cad_instances";
--> statement-breakpoint
DROP FUNCTION IF EXISTS cad_device_owner(text);
--> statement-breakpoint
DROP TABLE IF EXISTS "cad_devices";
