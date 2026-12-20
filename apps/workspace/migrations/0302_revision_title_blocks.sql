-- What a revision's title block printed, kept on the version (Revisions menu, v14).
--
-- The reading of a document's title block (`revision_facts`, read during
-- ingestion) describes the current bytes only, and the next upload replaces it.
-- So the code and the issue date are copied onto the version they were read
-- from, before a newer one replaces it: "Revision 3 · issued 27 Nov · title
-- block: C" stays true after Revision 4 is in. Both are NULL until read, and
-- stay NULL for a sheet whose title block could not be read.
ALTER TABLE "document_versions"
  ADD COLUMN IF NOT EXISTS "title_block_code" text,
  ADD COLUMN IF NOT EXISTS "title_block_issued_on" date;
--> statement-breakpoint
ALTER TABLE "document_versions"
  ADD CONSTRAINT document_versions_title_block_code_bounded
    CHECK ("title_block_code" IS NULL OR char_length(btrim("title_block_code")) BETWEEN 1 AND 16);
