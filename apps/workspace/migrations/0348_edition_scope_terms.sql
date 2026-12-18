-- 0348: the plain words people use for the buildings an edition's scope covers
-- (ADR-0178), such as "Hochhaus" for OIB-RL 2.3, beside its `applies_when`
-- (0221). Search reads them: a question with one of them names the edition, so
-- a special part whose scope the building leaves open keeps its place for it.
-- The wire checks that a citation of the record quotes each word; the SQL
-- holds only that the list is there, empty for every edition until now.
--
-- A column on a table that already carries its policies (0202, 0205);
-- revisions stay append-only, so the words change by a new revision.
ALTER TABLE "knowledge_edition_revisions" ADD COLUMN IF NOT EXISTS "scope_terms" text[] DEFAULT '{}' NOT NULL;
