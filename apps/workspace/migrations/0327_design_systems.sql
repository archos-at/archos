-- 0327: an office's own design systems (docs/design/file-design-system.md,
-- "Office design systems: later, decided now", slice 6a).
--
-- `design_systems` holds one look: the office's (`scope` organization, at most
-- one per office) or one project's own (`scope` project, at most one per
-- project). Resolution takes the project's, else the office's, else the brand
-- default the BFF ships, whole. `design` is design.json, `readme` README.md;
-- `revision` is the compiler's sha256 over both and every file it was given.
-- A row is written only after the shared compiler accepted it: a refused system
-- is never stored.
--
-- `design_system_files` holds the files: the office's fonts, licence texts,
-- assets and templates (16 MiB a file, 24 MiB a system, checked by the BFF), and
-- what the compiler made from them (`manifest.json`, `build/`), replaced whole
-- on every save. `(design_system_id, organization_id)` references the system's
-- own pair, so a file cannot name a system of another office.
CREATE TABLE IF NOT EXISTS "design_systems" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "scope" text NOT NULL,
  "project_id" uuid,
  "name" text NOT NULL,
  "revision" text NOT NULL,
  "design" jsonb NOT NULL,
  "readme" text NOT NULL,
  "created_by" text NOT NULL,
  "updated_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT design_systems_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT design_systems_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT design_systems_scope_holder CHECK (
    ("scope" = 'organization' AND "project_id" IS NULL) OR ("scope" = 'project' AND "project_id" IS NOT NULL)
  ),
  CONSTRAINT design_systems_name_bounded CHECK (char_length("name") BETWEEN 1 AND 120),
  CONSTRAINT design_systems_revision_hex CHECK ("revision" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT design_systems_design_object CHECK (jsonb_typeof("design") = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "design_systems_office_key"
  ON "design_systems" ("organization_id") WHERE "scope" = 'organization';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "design_systems_project_key"
  ON "design_systems" ("organization_id", "project_id") WHERE "scope" = 'project';
--> statement-breakpoint
SELECT secure_table('design_systems', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "design_system_files" (
  "design_system_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "path" text NOT NULL,
  "content" bytea NOT NULL,
  "size" integer NOT NULL,
  "sha256" text NOT NULL,
  PRIMARY KEY ("design_system_id", "path"),
  CONSTRAINT design_system_files_system_fk
    FOREIGN KEY ("design_system_id", "organization_id") REFERENCES "design_systems"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT design_system_files_size_bounded CHECK ("size" = octet_length("content") AND "size" <= 33554432)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "design_system_files_organization_idx" ON "design_system_files" ("organization_id");
--> statement-breakpoint
SELECT secure_table('design_system_files', 'organization_id = current_org()');
