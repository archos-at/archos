-- A hand-run rollback only: a page last read on a person's retry is recorded as opened.
UPDATE "document_room_pages" SET "trigger" = 'opened' WHERE "trigger" = 'retry';
ALTER TABLE "document_room_pages" DROP CONSTRAINT IF EXISTS document_room_pages_trigger_known;
ALTER TABLE "document_room_pages"
  ADD CONSTRAINT document_room_pages_trigger_known CHECK ("trigger" IN ('opened', 'agent', 'scale'));
