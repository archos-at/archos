-- Reverse 0317. Lossy by design: an Anmerkung set from an answer keeps its
-- text, place and thread, and forgets which answer it came from; that answer
-- can then be set on its document again.
DROP INDEX IF EXISTS "uniq_document_annotations_answer_message";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_answer_message_fkey";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "answer_message_id";
