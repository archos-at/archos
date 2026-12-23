-- 0369: the state of a linked model reaches its project without anyone exporting it (ADR-0231).
--
-- `cad_models`: one model of a project, whoever has it open and from wherever. It
-- names the one document its versions go to, by id: renamed, moved, or opened
-- from another path, it stays the same file, and two models never share one.
-- `document_id` has no foreign key on purpose: a document somebody deleted is
-- told apart from one that never was, and sharing then stops.
-- `cad_pieces`: one element as it was at some moment, by the hash of its
-- content, gzipped. Kept per project, so it leaves with the project.
-- `cad_states`: the whole model at one moment, as a list of pieces.
--
-- ## RLS
--
-- The office's, like the document they become. Which member may read or write
-- them is asked of the project before every query.
CREATE TABLE IF NOT EXISTS "cad_models" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "teamwork_key" text,
  "document_id" uuid,
  "paused_at" timestamp with time zone,
  "paused_by" text,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT cad_models_id_project UNIQUE ("id", "project_id"),
  CONSTRAINT cad_models_paused_by_someone CHECK (("paused_at" IS NULL) = ("paused_by" IS NULL)),
  CONSTRAINT cad_models_key_shape CHECK ("teamwork_key" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_cad_models_teamwork" ON "cad_models" ("project_id", "teamwork_key") WHERE "teamwork_key" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_cad_models_document" ON "cad_models" ("document_id") WHERE "document_id" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('cad_models', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cad_pieces" (
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "hash" text NOT NULL,
  "content" bytea NOT NULL,
  "asked_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("project_id", "hash"),
  CONSTRAINT cad_pieces_hash_shape CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "cad_pieces" ALTER COLUMN "content" SET STORAGE EXTERNAL;
--> statement-breakpoint
SELECT secure_table('cad_pieces', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cad_states" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "model_id" uuid NOT NULL,
  "content_hash" text NOT NULL,
  "frame" jsonb NOT NULL,
  "elements" jsonb NOT NULL,
  "occasion" text NOT NULL,
  "message" text,
  "version_id" uuid,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT cad_states_model FOREIGN KEY ("model_id", "project_id") REFERENCES "cad_models"("id", "project_id") ON DELETE CASCADE,
  CONSTRAINT cad_states_hash_shape CHECK ("content_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT cad_states_occasion_known CHECK ("occasion" IN ('opened', 'change', 'saved', 'calm', 'closing'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_states_model" ON "cad_states" ("model_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_states_version" ON "cad_states" ("version_id") WHERE "version_id" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('cad_states', 'organization_id = current_org()');
--> statement-breakpoint
ALTER TABLE "cad_project_links" ADD COLUMN IF NOT EXISTS "model_id" uuid REFERENCES "cad_models"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "cad_instances" ADD COLUMN IF NOT EXISTS "state_hash" text;
