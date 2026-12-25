-- Contract half: the release before has to run everywhere before this is applied.
-- Stops if a replaced source credential still names an external secret, which deleting the row would orphan.
-- Locks: brief ACCESS EXCLUSIVE on each altered table; a column drop rewrites nothing.
ALTER TABLE "revision_changes" DROP CONSTRAINT IF EXISTS "revision_changes_annotation_fk";
--> statement-breakpoint
ALTER TABLE "revision_changes" DROP COLUMN IF EXISTS "annotation_id", DROP COLUMN IF EXISTS "declared_row";
--> statement-breakpoint
ALTER TABLE "platform_lessons" DROP COLUMN IF EXISTS "helpful_votes", DROP COLUMN IF EXISTS "harmful_votes";
--> statement-breakpoint
DROP TABLE IF EXISTS "bff_job_lane_turns";
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'knowledge_source_credentials' AND column_name = 'replaced_at'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM knowledge_source_credentials
      WHERE replaced_at IS NOT NULL AND (secret_backend <> 'local-aes-gcm' OR vault_object_id IS NOT NULL)
    ) THEN
      RAISE EXCEPTION 'a replaced source credential still names a secret in the external vault: delete that secret and its row, then migrate again';
    END IF;
    DELETE FROM knowledge_source_credentials WHERE replaced_at IS NOT NULL;
    ALTER TABLE knowledge_source_credentials DROP COLUMN replaced_at;
  END IF;
END
$$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "knowledge_source_credentials_active" ON "knowledge_source_credentials" ("record_id");
--> statement-breakpoint
UPDATE "org_llm_credentials" SET "encrypted_key" = NULL WHERE "status" = 'revoked' AND "encrypted_key" IS NOT NULL;
--> statement-breakpoint
UPDATE "inbox_items" SET "payload" = "payload" - 'excerpt' WHERE "type" = 'base_knowledge.new_edition' AND "payload" ? 'excerpt';
--> statement-breakpoint
DELETE FROM "platform_retrieval_settings" WHERE "key" IN ('web.advanced_max_results', 'ris.max_results', 'ris.page_size', 'ris_catalog.max_matches');
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_budget_policies_active_unit"
  ON "budget_policies" ("organization_id", "scope", COALESCE("subject_id", ''), "currency") WHERE "status" = 'active';
--> statement-breakpoint
DROP INDEX IF EXISTS "uniq_budget_policies_active";
