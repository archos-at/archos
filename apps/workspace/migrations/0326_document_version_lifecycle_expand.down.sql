-- Reverse 0326. ORDER: roll the frontend back first; the newer build writes
-- drafts with review rounds and the state `discarded`, which the older build
-- cannot read.
--
-- Re-encodes what the newer build wrote in the old states: a draft with an
-- open round becomes in_review, a draft whose latest round asked for changes
-- on unchanged bytes becomes changes_requested, a discarded version rejected.
-- Withdrawn rounds are dropped. The new columns go.
UPDATE "document_versions" v
SET "state" = 'in_review',
  "submitted_by" = coalesce(v."submitted_by", r."requested_by"),
  "submitted_at" = coalesce(v."submitted_at", r."requested_at")
FROM "document_version_reviews" r
WHERE r."version_id" = v."id" AND r."outcome" = 'requested' AND v."state" = 'draft';
--> statement-breakpoint
UPDATE "document_versions" v
SET "state" = 'changes_requested',
  "review_comment" = coalesce(v."review_comment", r."comment", ''),
  "reviewed_by" = coalesce(v."reviewed_by", r."decided_by"),
  "reviewed_at" = coalesce(v."reviewed_at", r."decided_at")
FROM "document_version_reviews" r
WHERE r."version_id" = v."id" AND v."state" = 'draft'
  AND r."outcome" = 'changes_requested' AND r."decided_content_hash" IS NOT DISTINCT FROM v."content_hash"
  AND r."decided_at" = (SELECT max(l."decided_at") FROM "document_version_reviews" l WHERE l."version_id" = v."id");
--> statement-breakpoint
UPDATE "document_versions" v
SET "state" = 'rejected',
  "review_comment" = coalesce(v."review_comment", ''),
  "reviewed_by" = coalesce(v."reviewed_by", v."created_by"),
  "reviewed_at" = coalesce(v."reviewed_at", v."updated_at")
WHERE v."state" = 'discarded';
--> statement-breakpoint
DELETE FROM "document_version_reviews" WHERE "outcome" = 'withdrawn';
--> statement-breakpoint
ALTER TABLE "document_version_reviews" DROP CONSTRAINT IF EXISTS "document_version_reviews_outcome_known";
--> statement-breakpoint
ALTER TABLE "document_version_reviews" ADD CONSTRAINT "document_version_reviews_outcome_known"
  CHECK ("outcome" IN ('requested', 'approved', 'changes_requested', 'rejected'));
--> statement-breakpoint
ALTER TABLE "document_version_reviews" DROP COLUMN IF EXISTS "decided_content_hash";
--> statement-breakpoint
ALTER TABLE "document_version_reviews" DROP COLUMN IF EXISTS "requested_in_conversation_id";
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS "document_versions_state_known";
--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_state_known"
  CHECK ("state" IN ('draft', 'in_review', 'changes_requested', 'approved', 'published', 'superseded', 'rejected'));
--> statement-breakpoint
DROP TRIGGER IF EXISTS document_version_birth_is_fixed ON "document_versions";
--> statement-breakpoint
DROP FUNCTION IF EXISTS document_version_birth_is_fixed();
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS "document_versions_base_version_fkey";
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS "document_versions_restored_from_fkey";
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS "document_versions_created_by_actor_known";
--> statement-breakpoint
ALTER TABLE "document_versions" DROP COLUMN IF EXISTS "created_by_actor";
--> statement-breakpoint
ALTER TABLE "document_versions" DROP COLUMN IF EXISTS "created_in_conversation_id";
--> statement-breakpoint
ALTER TABLE "document_versions" DROP COLUMN IF EXISTS "base_version_id";
--> statement-breakpoint
ALTER TABLE "document_versions" DROP COLUMN IF EXISTS "restored_from_version_id";
