-- Reverse 0364. ORDER: roll the frontend back first; the newer build reads and writes these tables.
--
-- Lossy: states can no longer be compared by their pieces, and a model filed
-- again finds its document by name. The versions already filed stay.
ALTER TABLE "cad_instances" DROP COLUMN IF EXISTS "state_hash";
ALTER TABLE "cad_project_links" DROP COLUMN IF EXISTS "model_id";
DROP TABLE IF EXISTS "cad_states";
DROP TABLE IF EXISTS "cad_pieces";
DROP TABLE IF EXISTS "cad_models";
