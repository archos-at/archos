-- Whether the person who linked a model agreed that its state reaches the project.
-- NULL: linked before anybody asked. Such a model is shared with nobody until its person answers.
ALTER TABLE "cad_project_links" ADD COLUMN IF NOT EXISTS "shares" boolean;
UPDATE "cad_project_links" SET "shares" = true WHERE "model_id" IS NOT NULL AND "shares" IS NULL;
