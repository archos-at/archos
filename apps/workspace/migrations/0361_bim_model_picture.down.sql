-- Reverse 0361. ORDER: roll the frontend back first; the newer builds read and
-- write these columns. The pictures are drawn again from each model, but the
-- stored files the column named stay behind without a row: forget them first.
ALTER TABLE "bim_models" DROP COLUMN IF EXISTS "picture_drawn";
ALTER TABLE "bim_models" DROP COLUMN IF EXISTS "picture_file_id";
