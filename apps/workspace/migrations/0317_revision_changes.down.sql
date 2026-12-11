ALTER TABLE "revision_comparisons" DROP CONSTRAINT IF EXISTS revision_comparisons_older_page_positive;
ALTER TABLE "revision_comparisons" DROP COLUMN IF EXISTS "declared", DROP COLUMN IF EXISTS "older_page";
DROP TABLE IF EXISTS "revision_changes";
