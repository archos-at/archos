-- Reverse 0369: the old shape, empty. LOSSY: dropped values, deleted rows and erased keys stay gone.
-- Where an office holds a limit in both units, the newest stays active: the old index allows one.
ALTER TABLE "revision_changes" ADD COLUMN IF NOT EXISTS "annotation_id" uuid, ADD COLUMN IF NOT EXISTS "declared_row" integer;
--> statement-breakpoint
ALTER TABLE "revision_changes" DROP CONSTRAINT IF EXISTS "revision_changes_annotation_fk";
--> statement-breakpoint
ALTER TABLE "revision_changes" ADD CONSTRAINT "revision_changes_annotation_fk"
  FOREIGN KEY ("annotation_id") REFERENCES "document_annotations" ("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "platform_lessons"
  ADD COLUMN IF NOT EXISTS "helpful_votes" integer DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "harmful_votes" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "bff_job_lane_turns" (
  "lane" text PRIMARY KEY NOT NULL,
  "last_claimed_at" timestamp with time zone
);
--> statement-breakpoint
SELECT grid_secure_table('bff_job_lane_turns', 'lane = grid_current_org()');
--> statement-breakpoint
ALTER TABLE "knowledge_source_credentials" ADD COLUMN IF NOT EXISTS "replaced_at" timestamp with time zone;
--> statement-breakpoint
DROP INDEX IF EXISTS "knowledge_source_credentials_active";
--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_source_credentials_active"
  ON "knowledge_source_credentials" ("record_id") WHERE "replaced_at" IS NULL;
--> statement-breakpoint
UPDATE "budget_policies" SET "status" = 'superseded' WHERE "id" IN (
  SELECT "id" FROM (
    SELECT "id", row_number() OVER (PARTITION BY "organization_id", "scope", COALESCE("subject_id", '') ORDER BY "created_at" DESC, "id") AS place
    FROM "budget_policies" WHERE "status" = 'active'
  ) AS ranked WHERE place > 1
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_budget_policies_active"
  ON "budget_policies" ("organization_id", "scope", COALESCE("subject_id", '')) WHERE "status" = 'active';
--> statement-breakpoint
DROP INDEX IF EXISTS "uniq_budget_policies_active_unit";
