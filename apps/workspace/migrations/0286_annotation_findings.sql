-- 0286: an annotation can be a finding, the result of a check (see the
-- finding entry of CONTEXT.md). A comparison of two plans, a room-schedule check or a clause
-- check lands where people already work: on the page, in the project's open
-- points, in the protocol, carried to the next version. No table of its own: a
-- finding IS an annotation with two more facts, and keeps everything an
-- annotation has (thread, assignee, due date, accept/dismiss). Its evidence
-- ("measured 1.18 m +/- 0.02 m, required 1.20 m") is the `basis` every mark
-- already has.
--
-- `finding`: what the check found here, a text enum like `kind` and `status`.
-- NULL for an ordinary annotation.
--   deviation   the plan says something other than it should
--   undecidable the check could not decide
--   met         checked and in order (hidden unless asked for)
--   not_read    an AREA the check could not read, so a region
-- A finding sits on a place (point or region), never on a measurement shape:
-- a measurement is no open point, and a finding is one.
--
-- `finding_group_id`: the same finding marked on several documents (a balcony
-- in floor plan and elevation, an opening in a consultant's plan and the own
-- plan) shares one group, so each mark says "also in ...", the other ends read
-- by a join, never copied. Every finding has one; alone, it is its own group.
-- A group has no attributes of its own, so it is a value and has no table.
-- Which check found a finding is the comparison slice's own relation, not a
-- column here.
ALTER TABLE "document_annotations"
  ADD COLUMN IF NOT EXISTS "finding" text,
  ADD COLUMN IF NOT EXISTS "finding_group_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_finding_known";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_finding_known"
  CHECK ("finding" IS NULL OR "finding" IN ('deviation', 'undecidable', 'met', 'not_read'));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_finding_on_a_place";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_finding_on_a_place"
  CHECK ("finding" IS NULL OR "shape" IN ('point', 'region'));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_not_read_is_an_area";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_not_read_is_an_area"
  CHECK ("finding" IS DISTINCT FROM 'not_read' OR "shape" = 'region');
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_finding_grouped";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_finding_grouped"
  CHECK (("finding" IS NULL) = ("finding_group_id" IS NULL));
--> statement-breakpoint
-- "also in": the other marks of a group, read for every listed finding.
CREATE INDEX IF NOT EXISTS "idx_document_annotations_finding_group"
  ON "document_annotations" ("organization_id", "finding_group_id")
  WHERE "finding_group_id" IS NOT NULL;
