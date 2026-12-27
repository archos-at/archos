-- The stored picture of a model that a file card shows, and whether it was
-- tried: a model with nothing to draw is drawn, with no picture. FALSE for every
-- model there is, so each gets its picture the first time a card asks for it; a
-- new extraction sets it back.
ALTER TABLE "bim_models" ADD COLUMN IF NOT EXISTS "picture_file_id" uuid;
ALTER TABLE "bim_models" ADD COLUMN IF NOT EXISTS "picture_drawn" boolean NOT NULL DEFAULT false;
