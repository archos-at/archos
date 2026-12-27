-- Reverse 0354. ORDER: roll the frontend back first; the newer builds read and
-- write this column. The shapes are made again from each model's source, but the
-- stored files the column named stay behind without a row: forget them first.
ALTER TABLE "bim_models" DROP COLUMN IF EXISTS "shape_file_id";
