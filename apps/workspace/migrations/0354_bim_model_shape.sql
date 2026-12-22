-- The stored file that holds a model's shapes as a view draws them. NULL until
-- someone first looks at the model that way; a new extraction empties it again.
ALTER TABLE "bim_models" ADD COLUMN IF NOT EXISTS "shape_file_id" uuid;
