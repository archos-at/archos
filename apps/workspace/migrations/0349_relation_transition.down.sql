-- Reverse 0349. ORDER: roll the frontend back first; the newer build reads a
-- binding's transitional rule into the knowledge context.
--
-- Lossy: every binding's transitional rule goes. An answer about what bound
-- before then says the binding data holds none, as before.
ALTER TABLE "knowledge_relation_revisions" DROP COLUMN IF EXISTS "transition";
