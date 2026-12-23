-- Reverse 0366. ORDER: roll the frontend back first; the newer build reads and writes this column.
--
-- Lossy: a model whose person said no is shared again by the older build.
-- Take it off its project before rolling back.
ALTER TABLE "cad_project_links" DROP COLUMN IF EXISTS "shares";
