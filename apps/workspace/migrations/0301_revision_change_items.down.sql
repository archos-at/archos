-- Reverse 0301. ORDER: roll the frontend back first; the newer builds read and
-- write comparisons, bulk notes and the found-in link.
--
-- LOSSY: every comparison record (how a revision was aligned, why not, the points
-- a person picked, what each asked annotation got) and every bulk note record are
-- deleted. The change items stay, without the difference they came from; each
-- person's note on them stays, without its bulk record.
ALTER TABLE "annotation_notes" DROP CONSTRAINT IF EXISTS annotation_notes_bulk_note_fk;
ALTER TABLE "annotation_notes" DROP COLUMN IF EXISTS "bulk_note_id";
DROP TABLE IF EXISTS "annotation_bulk_notes";
DROP INDEX IF EXISTS "uniq_document_annotations_found";
ALTER TABLE "document_annotations"
  DROP CONSTRAINT IF EXISTS document_annotations_found_at_needs_kind,
  DROP CONSTRAINT IF EXISTS document_annotations_found_in_fk;
ALTER TABLE "document_annotations"
  DROP COLUMN IF EXISTS "found_at",
  DROP COLUMN IF EXISTS "found_in";
DROP TABLE IF EXISTS "revision_comparisons";
