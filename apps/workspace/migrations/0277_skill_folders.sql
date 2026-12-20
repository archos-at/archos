-- 0277: every platform skill is a folder (ADR-0206).
--
-- `platform_skill_files` holds each file of a platform skill, SKILL.md
-- included; SKILL.md is the source of truth and the row's name, description,
-- metadata and body are derived from it on every write. `revision` is the
-- SHA-256 over the sorted `path:sha256` lines of the folder: the value a write
-- names to say which version it edits, and the key the agent caches files by.
-- `delivery` admits `always`: served to every agent of every office, listed and
-- read on demand, never switchable. `platform_skill_audit` records who wrote
-- what; it has no foreign key, so a deleted skill keeps its history.
--
-- Every existing row gets a SKILL.md built from its columns. A JSON string and
-- a JSON object are valid YAML, so to_json and jsonb text serve as the
-- frontmatter values.

CREATE TABLE IF NOT EXISTS "platform_skill_files" (
  "skill_id" uuid NOT NULL REFERENCES "platform_skills"("id") ON DELETE CASCADE,
  "path" text NOT NULL,
  "content" bytea NOT NULL,
  "size" integer NOT NULL,
  "sha256" text NOT NULL,
  "is_text" boolean NOT NULL,
  PRIMARY KEY ("skill_id", "path")
);
--> statement-breakpoint
SELECT secure_platform_table('platform_skill_files');
--> statement-breakpoint
ALTER TABLE "platform_skills" ADD COLUMN IF NOT EXISTS "revision" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "platform_skills" DROP CONSTRAINT IF EXISTS "platform_skills_delivery_check";
--> statement-breakpoint
ALTER TABLE "platform_skills"
  ADD CONSTRAINT "platform_skills_delivery_check" CHECK ("delivery" IN ('offer', 'always'));
--> statement-breakpoint
COMMENT ON COLUMN "platform_skills"."delivery" IS
  'offer = listed on every org Skills tab, off until that org switches it on. always = served to every agent of every office, not switchable, wins over an office, person or project row of its name (ADR-0206).';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "platform_skill_audit" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "skill_id" uuid,
  "skill_name" text NOT NULL,
  "action" text NOT NULL,
  "revision" text DEFAULT '' NOT NULL,
  "delivery" text,
  "published" boolean,
  "actor" text NOT NULL,
  "actor_email" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "platform_skill_audit_action_check"
    CHECK ("action" IN ('create', 'update', 'files', 'import', 'publish', 'unpublish', 'delete'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_platform_skill_audit_skill"
  ON "platform_skill_audit" USING btree ("skill_id", "created_at");
--> statement-breakpoint
SELECT secure_platform_table('platform_skill_audit');
--> statement-breakpoint
-- The audit names platform staff by email: only the platform role reads it.
REVOKE SELECT ON "platform_skill_audit" FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('REVOKE SELECT ON %I FROM %I', 'platform_skill_audit', rls_role('rw'));
  EXECUTE 'DROP POLICY IF EXISTS tenant_isolation ON "platform_skill_audit"';
  EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (current_user::text = rls_role(''platform''))', 'platform_skill_audit');
END $$;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", 'SKILL.md', "file"."content", octet_length("file"."content"),
       encode(sha256("file"."content"), 'hex'), true
FROM "platform_skills"
CROSS JOIN LATERAL (
  SELECT convert_to(
    '---' || E'\n'
      || 'name: ' || to_json("platform_skills"."name")::text || E'\n'
      || 'description: ' || to_json("platform_skills"."description")::text || E'\n'
      || CASE WHEN "platform_skills"."metadata" = '{}'::jsonb THEN ''
              ELSE 'metadata: ' || "platform_skills"."metadata"::text || E'\n' END
      || '---' || E'\n\n'
      || "platform_skills"."body" || E'\n',
    'UTF8'
  ) AS "content"
) AS "file"
ON CONFLICT ("skill_id", "path") DO NOTHING;
--> statement-breakpoint
UPDATE "platform_skills"
SET "revision" = "folder"."revision"
FROM (
  SELECT "skill_id",
         encode(sha256(convert_to(
           string_agg("path" || ':' || "sha256", E'\n' ORDER BY convert_to("path", 'UTF8')),
           'UTF8'
         )), 'hex') AS "revision"
  FROM "platform_skill_files"
  GROUP BY "skill_id"
) AS "folder"
WHERE "folder"."skill_id" = "platform_skills"."id";
