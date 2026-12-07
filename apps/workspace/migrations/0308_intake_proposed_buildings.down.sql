-- Reverse 0308. ORDER: roll the frontend back first; the newer build reads the
-- column on every setup view and writes it on every `propose` op.
--
-- Lossy for proposals nobody has decided yet: they and the values held for
-- them are gone, and the next reading proposes them again. A dismissed name
-- stays in `dismissed`.
ALTER TABLE "project_intakes" DROP CONSTRAINT IF EXISTS "project_intakes_proposed_buildings_array";
--> statement-breakpoint
ALTER TABLE "project_intakes" DROP COLUMN IF EXISTS "proposed_buildings";
