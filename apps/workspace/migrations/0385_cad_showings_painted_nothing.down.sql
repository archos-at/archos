-- Reverse 0377. The older build reads an answer that painted nothing as one
-- whose highlight ended.
ALTER TABLE "cad_showings" DROP COLUMN IF EXISTS "painted_nothing";
