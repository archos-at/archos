\set ON_ERROR_STOP on
-- Reverse 0274: every skill an office skill again. Refused while a personal or
-- project skill exists: dropping its holder would hand a person's or a
-- project's skill to the whole office, or collide with an office skill's name.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "skills" WHERE "scope" <> 'organization') THEN
    RAISE EXCEPTION 'personal or project skills exist; move or remove them before reversing 0274';
  END IF;
END $$;
--> statement-breakpoint
UPDATE "skill_categories"
  SET "name" = 'OIB',
      "description" = 'OIB-Richtlinien, Bestand und Einreichung — das Baurecht im engeren Sinn.',
      "slug" = 'oib',
      "updated_at" = now()
  WHERE "id" = '0b1b0000-0000-4000-8000-000000000001' AND "organization_id" IS NULL AND "slug" = 'processes';
--> statement-breakpoint
SELECT secure_table('skills', 'organization_id = current_org()');
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_skills_user_name";
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_skills_project_name";
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_skills_org_name";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_skills_org_name" ON "skills" ("organization_id", "name");
--> statement-breakpoint
ALTER TABLE "skills" DROP CONSTRAINT IF EXISTS "skills_scope_holder";
--> statement-breakpoint
ALTER TABLE "skills" DROP CONSTRAINT IF EXISTS "skills_project_fk";
--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN IF EXISTS "owner_user_id";
--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN IF EXISTS "project_id";
--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN IF EXISTS "scope";
