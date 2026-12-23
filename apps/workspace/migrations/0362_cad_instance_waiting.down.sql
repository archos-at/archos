-- Reverse 0362. ORDER: roll the frontend back first; the newer build writes the column with every sync.
ALTER TABLE "cad_instances" DROP COLUMN IF EXISTS "waiting";
