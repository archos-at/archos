-- 0315: plan checks („Abgleich“) are retired, code and data (ADR-0218). No
-- office used them in sixty days, so nothing is kept for a later reader.
--
-- ORDER: the build that no longer reads these tables ships with this
-- migration; the build before it answers 500 on the plan check routes once it
-- runs, and nobody calls them.
--
-- 1. The Anmerkungen that were a plan check's findings go: they were proposals
--    and marks the agent set for a check nobody can open any more. Their
--    replies, photos and wakes go with them (ON DELETE CASCADE).
-- 2. The five tables go, children first.
-- 3. The `plan-checks` platform skill goes: it is served to every agent of every
--    office (`always`) and tells it to call operations that no longer exist.
--    Its audit keeps a `delete` row, as a delete in Platform -> Skills does.

DELETE FROM "document_annotations"
WHERE "id" IN (SELECT "annotation_id" FROM "plan_check_findings");
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_not_raised";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_findings";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_points";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_check_documents";
--> statement-breakpoint
DROP TABLE IF EXISTS "plan_checks";
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'delete', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'plan-checks';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "name" = 'plan-checks';
