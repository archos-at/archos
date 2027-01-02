-- Reverse 0435. ORDER: roll the frontend back first; the newer build reads and writes this column.
ALTER TABLE "cad_calls" DROP COLUMN IF EXISTS "person_waits";
