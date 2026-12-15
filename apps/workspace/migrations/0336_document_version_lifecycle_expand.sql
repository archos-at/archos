-- 0336: the simpler version lifecycle, expand step (ADR-0222, amends ADR-0054).
--
-- A version is stored as draft, published, superseded or discarded. Review is
-- the `document_version_reviews` round, not a state: an open round on a draft
-- is "in review", and a draft whose latest round asked for changes, with its
-- bytes unchanged since, is "changes requested". `versionStanding` derives that
-- in one place.
--
-- This is the expand step. The new build stops WRITING in_review,
-- changes_requested and rejected, but every reader takes both encodings, so the
-- state CHECK is widened to the union and stays wide until the contract step
-- migrates the old rows. `approved` leaves the CHECK: no transition has reached
-- it since 0249, and the rows that hold it anyway are counted and moved to
-- draft below: the newest per document, unless the document already has an
-- open version; every other one to discarded, which the open-version index needs.
--
-- New columns on document_versions:
--   created_by_actor           who made the version, a person or the agent; never rewritten
--   created_in_conversation_id the chat it was made in; never rewritten
--                              (origin_conversation_id keeps meaning "the last chat that wrote it")
--   base_version_id            the current version a draft was forked from; a draft
--                              whose base is no longer current is stale and waits
--                              for a person's yes before it becomes current
--   restored_from_version_id   the signed-off version a restored draft copies
-- New columns on document_version_reviews:
--   decided_content_hash          the bytes a changes_requested decision was about
--   requested_in_conversation_id  the chat that opened the round, when the agent did
-- And the outcome `withdrawn`: the requester took the draft back before a decision.
ALTER TABLE "document_versions" ADD COLUMN IF NOT EXISTS "created_by_actor" text DEFAULT 'human' NOT NULL;
--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN IF NOT EXISTS "created_in_conversation_id" text;
--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN IF NOT EXISTS "base_version_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN IF NOT EXISTS "restored_from_version_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS "document_versions_created_by_actor_known";
--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_created_by_actor_known"
  CHECK ("created_by_actor" IN ('human', 'agent'));
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS "document_versions_base_version_fkey";
--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_base_version_fkey"
  FOREIGN KEY ("base_version_id", "document_id") REFERENCES "document_versions" ("id", "document_id") ON DELETE SET NULL ("base_version_id");
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS "document_versions_restored_from_fkey";
--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_restored_from_fkey"
  FOREIGN KEY ("restored_from_version_id", "document_id") REFERENCES "document_versions" ("id", "document_id") ON DELETE SET NULL ("restored_from_version_id");
--> statement-breakpoint
-- Who made a version is a fact of its birth, and rows older than this column do
-- not record it: origin_conversation_id names the last chat that wrote, which
-- may be an agent write on a person's draft. So every older row keeps the
-- column default, made by a person in no chat, and the agent's own-work rights
-- (withdraw, discard) start with the drafts made after this migration. No UPDATE
-- touches the two columns, so the migration runs twice without meeting the
-- trigger below.
CREATE OR REPLACE FUNCTION document_version_birth_is_fixed() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW."created_by_actor" IS DISTINCT FROM OLD."created_by_actor"
     OR NEW."created_in_conversation_id" IS DISTINCT FROM OLD."created_in_conversation_id" THEN
    RAISE EXCEPTION 'document_versions.created_by_actor and created_in_conversation_id are never rewritten';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS document_version_birth_is_fixed ON "document_versions";
--> statement-breakpoint
CREATE TRIGGER document_version_birth_is_fixed
  BEFORE UPDATE OF "created_by_actor", "created_in_conversation_id" ON "document_versions"
  FOR EACH ROW EXECUTE FUNCTION document_version_birth_is_fixed();
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS "document_versions_state_known";
--> statement-breakpoint
DO $$
DECLARE
  approved_rows integer;
  undated_rows integer;
BEGIN
  SELECT count(*) INTO approved_rows FROM "document_versions" WHERE "state" = 'approved';
  RAISE NOTICE '0336: % version(s) stored as approved move to draft (or discarded beside an open version)', approved_rows;
  SELECT count(*) INTO undated_rows
    FROM "document_versions" WHERE "state" IN ('published', 'superseded') AND "published_at" IS NULL;
  RAISE NOTICE '0336: % signed-off version(s) have no published_at; the base backfill dates them by created_at', undated_rows;
END
$$;
--> statement-breakpoint
UPDATE "document_versions" v
SET "state" = CASE
    WHEN ranked."newest" AND NOT EXISTS (
      SELECT 1 FROM "document_versions" o
      WHERE o."document_id" = v."document_id" AND o."id" <> v."id"
        AND o."state" IN ('draft', 'in_review', 'changes_requested')
    ) THEN 'draft'
    ELSE 'discarded'
  END,
  "updated_at" = now()
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "document_id" ORDER BY "version_number" DESC) = 1 AS "newest"
  FROM "document_versions" WHERE "state" = 'approved'
) ranked
WHERE v."id" = ranked."id";
--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_state_known"
  CHECK ("state" IN ('draft', 'published', 'superseded', 'discarded', 'in_review', 'changes_requested', 'rejected'));
--> statement-breakpoint
-- A draft's base: the version that was current when the draft was made.
UPDATE "document_versions" d
SET "base_version_id" = (
  SELECT c."id" FROM "document_versions" c
  WHERE c."document_id" = d."document_id" AND c."id" <> d."id"
    AND c."state" IN ('published', 'superseded')
    AND coalesce(c."published_at", c."created_at") <= d."created_at"
  ORDER BY coalesce(c."published_at", c."created_at") DESC, c."version_number" DESC
  LIMIT 1
)
WHERE d."state" IN ('draft', 'in_review', 'changes_requested') AND d."base_version_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "document_version_reviews" ADD COLUMN IF NOT EXISTS "decided_content_hash" text;
--> statement-breakpoint
ALTER TABLE "document_version_reviews" ADD COLUMN IF NOT EXISTS "requested_in_conversation_id" text;
--> statement-breakpoint
ALTER TABLE "document_version_reviews" DROP CONSTRAINT IF EXISTS "document_version_reviews_outcome_known";
--> statement-breakpoint
ALTER TABLE "document_version_reviews" ADD CONSTRAINT "document_version_reviews_outcome_known"
  CHECK ("outcome" IN ('requested', 'approved', 'changes_requested', 'rejected', 'withdrawn'));
--> statement-breakpoint
-- The rounds 0136's backfill skipped, so that every reader can key on rounds:
-- a version in review with no open round, and a refused version with no round.
INSERT INTO "document_version_reviews"
  ("organization_id", "document_id", "version_id", "requested_by", "requested_by_actor", "requested_at")
SELECT v."organization_id", v."document_id", v."id",
  coalesce(v."submitted_by", v."created_by"), coalesce(v."submitted_by_actor", 'human'), coalesce(v."submitted_at", v."updated_at")
FROM "document_versions" v
WHERE v."state" = 'in_review'
  AND NOT EXISTS (SELECT 1 FROM "document_version_reviews" r WHERE r."version_id" = v."id" AND r."outcome" = 'requested');
--> statement-breakpoint
INSERT INTO "document_version_reviews"
  ("organization_id", "document_id", "version_id", "requested_by", "requested_by_actor", "requested_at",
   "outcome", "decided_by", "decided_at", "comment")
SELECT v."organization_id", v."document_id", v."id",
  coalesce(v."submitted_by", v."created_by"), coalesce(v."submitted_by_actor", 'human'),
  coalesce(v."submitted_at", v."reviewed_at", v."updated_at"),
  v."state", coalesce(v."reviewed_by", v."created_by"), coalesce(v."reviewed_at", v."updated_at"),
  coalesce(v."review_comment", '')
FROM "document_versions" v
WHERE v."state" IN ('changes_requested', 'rejected')
  AND NOT EXISTS (SELECT 1 FROM "document_version_reviews" r WHERE r."version_id" = v."id");
--> statement-breakpoint
-- A version still stored as changes_requested was never edited since the
-- decision (an edit moves it to draft), so its bytes are what was decided.
UPDATE "document_version_reviews" r
SET "decided_content_hash" = v."content_hash"
FROM "document_versions" v
WHERE r."version_id" = v."id" AND v."state" = 'changes_requested'
  AND r."outcome" = 'changes_requested' AND r."decided_content_hash" IS NULL;
