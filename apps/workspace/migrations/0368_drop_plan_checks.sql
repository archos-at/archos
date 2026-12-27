-- 0368: drop the five tables of the retired plan checks (ADR-0218). Migration
-- 0315 took their use away and left them for the build before it; this is the
-- contract half it names. Production has to run a build with 0315 first: an
-- older build reads and writes them.
DROP TABLE IF EXISTS "plan_check_not_raised";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_findings";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_points";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_documents";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_checks";
