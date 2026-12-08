-- 0308: `project_intakes.proposed_buildings` — the buildings a setup reading
-- found in the documents and proposes, each with its name, the quote and page
-- that name it, and the values the reading found for it (KAN-102).
--
-- A proposal is not a building: the profile holds no key for it, so nothing
-- derives, asks or cites it until a person confirms it in the setup. Confirming
-- adds the building to the profile and attaches the held values as suggestions;
-- dismissing drops it and adds its name to `dismissed`, so no reading proposes
-- it again.
--
-- Adding a column with a constant default is a catalog update in PostgreSQL
-- 11+, so no row is rewritten.
ALTER TABLE "project_intakes"
  ADD COLUMN IF NOT EXISTS "proposed_buildings" jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
-- Dropped first so the migration re-applies cleanly.
ALTER TABLE "project_intakes" DROP CONSTRAINT IF EXISTS "project_intakes_proposed_buildings_array";
--> statement-breakpoint
ALTER TABLE "project_intakes"
  ADD CONSTRAINT "project_intakes_proposed_buildings_array"
  CHECK (jsonb_typeof("proposed_buildings") = 'array');
--> statement-breakpoint
COMMENT ON COLUMN "project_intakes"."proposed_buildings" IS
  'Buildings a setup reading proposes that no person has confirmed or dismissed yet, with the values held for each (migration 0308). Never read as buildings of the profile.';
