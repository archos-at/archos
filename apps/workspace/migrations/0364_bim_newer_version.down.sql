-- Reverse 0364. ORDER: roll the frontend back first; the newer build reads the column with every model.
ALTER TABLE "bim_models" DROP CONSTRAINT IF EXISTS "bim_models_newer_version_known";
ALTER TABLE "bim_models" DROP COLUMN IF EXISTS "newer_version";
