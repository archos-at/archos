-- 0274: a skill is held by a person, an office or a project (ADR-0203).
--
-- `skills` held one organization's rows, unique on (organization_id, name).
-- It now holds three kinds, told apart by `scope`:
--
--   organization  the office's skill: every member reads it, org:skills:manage writes it
--   project       a project's skill: `project_id` names the project
--   user          a person's own skill: `owner_user_id` names them, nobody else reads it
--
-- Every stored row is an office skill, which is the column's default, so no
-- stored skill changes meaning. Names are unique within one scope; across
-- scopes the narrower one shadows the wider when the agent resolves them
-- (project, then person, then office).
--
-- The policy adds two things to the organization's: a project row's project
-- is in the same organization, and a personal row is read by its owner or a
-- system reader only (the pattern of 0263 and 0269). The project reference is a
-- composite key, so a row cannot point at another organization's project.
--
-- The platform category the `oib` collection stood in (seeded by 0089) is the
-- category of the `processes` collection now: its id stays, so an offer filed
-- under it by id stays filed.
ALTER TABLE "skills" ADD COLUMN IF NOT EXISTS "scope" text DEFAULT 'organization' NOT NULL;
--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN IF NOT EXISTS "project_id" uuid;
--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN IF NOT EXISTS "owner_user_id" text;
--> statement-breakpoint
ALTER TABLE "skills" DROP CONSTRAINT IF EXISTS "skills_project_fk";
--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_project_fk"
  FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "skills" DROP CONSTRAINT IF EXISTS "skills_scope_holder";
--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_scope_holder" CHECK (
  ("scope" = 'organization' AND "project_id" IS NULL AND "owner_user_id" IS NULL)
  OR ("scope" = 'project' AND "project_id" IS NOT NULL AND "owner_user_id" IS NULL)
  OR ("scope" = 'user' AND "owner_user_id" IS NOT NULL AND "project_id" IS NULL)
);
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_skills_org_name";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_skills_org_name" ON "skills" ("organization_id", "name")
  WHERE "scope" = 'organization';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_skills_project_name" ON "skills" ("organization_id", "project_id", "name")
  WHERE "scope" = 'project';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_skills_user_name" ON "skills" ("organization_id", "owner_user_id", "name")
  WHERE "scope" = 'user';
--> statement-breakpoint
SELECT secure_table('skills',
  'organization_id = current_org() AND (project_id IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.organization_id = current_org())) AND (scope <> ''user'' OR owner_user_id = current_user_id() OR current_system_reader() IS NOT NULL)');
--> statement-breakpoint
UPDATE "skill_categories"
  SET "name" = 'Arbeitsweisen',
      "description" = 'Wie eine Arbeit angegangen wird: prüfen, einreichen, berichten. Die Regeln selbst kommen aus dem Wissen des Standorts.',
      "slug" = 'processes',
      "updated_at" = now()
  WHERE "id" = '0b1b0000-0000-4000-8000-000000000001' AND "organization_id" IS NULL AND "slug" = 'oib';
--> statement-breakpoint
COMMENT ON COLUMN "skills"."scope" IS
  'Who holds the skill: organization (the office, every member reads it), project (project_id) or user (owner_user_id, read by the owner only). The narrower scope shadows the wider of the same name (ADR-0203).';
