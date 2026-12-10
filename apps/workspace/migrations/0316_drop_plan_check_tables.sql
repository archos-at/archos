-- 0316: the contract half of retiring plan checks (ADR-0218). 0315 removed
-- their code and data and kept the tables, so the build before it could still
-- run; this drops the five tables, children first. ORDER: merge only once
-- production runs a build from 0315 on: an older one reads these tables.

DROP TABLE IF EXISTS "plan_check_not_raised";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_findings";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_points";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_documents";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_checks";
