-- Reverse 0302. ORDER: roll the frontend back first; the newer builds read and
-- write the title block of each revision.
--
-- LOSSY: the title-block code and issue date kept on each older revision are
-- dropped. The current revision's reading stays with the knowledge layer.
ALTER TABLE "document_versions" DROP CONSTRAINT IF EXISTS document_versions_title_block_code_bounded;
ALTER TABLE "document_versions"
  DROP COLUMN IF EXISTS "title_block_issued_on",
  DROP COLUMN IF EXISTS "title_block_code";
