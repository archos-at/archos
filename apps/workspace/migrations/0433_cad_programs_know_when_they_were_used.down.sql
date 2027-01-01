-- Reverse 0433. ORDER: roll the frontend back first; the newer build reads and writes this column.
ALTER TABLE "cad_instances" DROP COLUMN IF EXISTS "used_at";
