-- Reverse 0297. ORDER: roll the frontend back first; the newer builds read and
-- write review rounds, notes, visits and the new annotation columns.
--
-- LOSSY: every review round, its people and their responses, every guest, every note on a
-- change and every visit are deleted. Change items are deleted, since the old
-- kind CHECK has no place for them. Titles, guest visibility and the drafter's
-- done marks are dropped with their columns.
DROP TABLE IF EXISTS "review_visits";
DROP TABLE IF EXISTS "annotation_notes";
DROP TABLE IF EXISTS "drawing_review_people";
DROP TABLE IF EXISTS "drawing_reviews";
DROP TABLE IF EXISTS "review_guests";
DELETE FROM "document_annotations" WHERE "kind" = 'change';
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS document_annotations_change_is_found;
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS document_annotations_agent_needs_a_person;
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_agent_needs_a_person
    CHECK ("author_kind" = 'person' OR "status" IN ('proposed', 'dismissed') OR "accepted_by" IS NOT NULL);
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS document_annotations_kind_known;
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_kind_known CHECK ("kind" IN ('hint', 'question', 'defect'));
ALTER TABLE "document_annotations"
  DROP CONSTRAINT IF EXISTS document_annotations_change_shape,
  DROP CONSTRAINT IF EXISTS document_annotations_sent_after_done,
  DROP CONSTRAINT IF EXISTS document_annotations_done_in_bounded,
  DROP CONSTRAINT IF EXISTS document_annotations_done_while_open,
  DROP CONSTRAINT IF EXISTS document_annotations_done_how_known,
  DROP CONSTRAINT IF EXISTS document_annotations_done_complete,
  DROP CONSTRAINT IF EXISTS document_annotations_shared_with_bounded,
  DROP CONSTRAINT IF EXISTS document_annotations_title_length;
ALTER TABLE "document_annotations"
  DROP COLUMN IF EXISTS "change",
  DROP COLUMN IF EXISTS "sent_at",
  DROP COLUMN IF EXISTS "done_in",
  DROP COLUMN IF EXISTS "done_how",
  DROP COLUMN IF EXISTS "done_at",
  DROP COLUMN IF EXISTS "done_by",
  DROP COLUMN IF EXISTS "shared_with",
  DROP COLUMN IF EXISTS "title";
