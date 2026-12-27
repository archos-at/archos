-- A person's „Erneut lesen“ reads a failed page before its retry time, and the page keeps what started its read.
ALTER TABLE "document_room_pages" DROP CONSTRAINT IF EXISTS document_room_pages_trigger_known;
ALTER TABLE "document_room_pages"
  ADD CONSTRAINT document_room_pages_trigger_known CHECK ("trigger" IN ('opened', 'agent', 'scale', 'retry'));
