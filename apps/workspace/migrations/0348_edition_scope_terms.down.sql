-- Reverse 0348. ORDER: roll the frontend back first; the newer build reads an
-- edition's scope words into the chain.
--
-- Lossy: every edition's scope words go. A question then names a special part
-- only by its number or a word of its title, as before.
ALTER TABLE "knowledge_edition_revisions" DROP COLUMN IF EXISTS "scope_terms";
