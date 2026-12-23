-- Reverse 0367. ORDER: roll the frontend back first; the newer build calls the function and writes the column.
DROP FUNCTION IF EXISTS cad_office_devices(boolean);
ALTER TABLE "cad_models" DROP COLUMN IF EXISTS "copying_since";
ALTER TABLE "cad_devices" DROP COLUMN IF EXISTS "model";
