-- Reverse 0308. ORDER: roll the frontend back first; the newer builds read and
-- write these columns. NOT lossless for a document stored after the switch: its
-- bytes are only in the file service, and its row has no object key to go back to.
ALTER TABLE "documents" DROP COLUMN IF EXISTS "files_revision";
--> statement-breakpoint
ALTER TABLE "document_versions" DROP COLUMN IF EXISTS "file_id";
--> statement-breakpoint
ALTER TABLE "documents" DROP COLUMN IF EXISTS "file_id";
