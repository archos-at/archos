-- Reverse 0374. Lossy: every recorded decision and its history go with the tables.
DROP TABLE IF EXISTS "project_decision_events";
--> statement-breakpoint
DROP FUNCTION IF EXISTS project_decision_events_only_added();
--> statement-breakpoint
DROP TABLE IF EXISTS "project_decision_sources";
--> statement-breakpoint
DROP TABLE IF EXISTS "project_decision_replacements";
--> statement-breakpoint
DROP TABLE IF EXISTS "project_decisions";
