-- 0364: a model that was read once stays readable while its next version is read: `reading`, `failed`, or nothing.
--
-- Locks: ACCESS EXCLUSIVE for the catalog update; the column is nullable, so no row is rewritten.
ALTER TABLE "bim_models" ADD COLUMN IF NOT EXISTS "newer_version" text;
ALTER TABLE "bim_models" DROP CONSTRAINT IF EXISTS "bim_models_newer_version_known";
ALTER TABLE "bim_models" ADD CONSTRAINT "bim_models_newer_version_known" CHECK ("newer_version" IN ('reading', 'failed')) NOT VALID;
ALTER TABLE "bim_models" VALIDATE CONSTRAINT "bim_models_newer_version_known";
