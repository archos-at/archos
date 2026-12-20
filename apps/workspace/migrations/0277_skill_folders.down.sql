-- Reverse 0277. Lossy: the files beside SKILL.md and the audit go, and an
-- `always` skill becomes an offer every office has to switch on again.

DROP TABLE IF EXISTS "platform_skill_audit";
--> statement-breakpoint
DROP TABLE IF EXISTS "platform_skill_files";
--> statement-breakpoint
UPDATE "platform_skills" SET "delivery" = 'offer' WHERE "delivery" <> 'offer';
--> statement-breakpoint
ALTER TABLE "platform_skills" DROP CONSTRAINT IF EXISTS "platform_skills_delivery_check";
--> statement-breakpoint
ALTER TABLE "platform_skills"
  ADD CONSTRAINT "platform_skills_delivery_check" CHECK ("delivery" IN ('offer'));
--> statement-breakpoint
ALTER TABLE "platform_skills" DROP COLUMN IF EXISTS "revision";
