-- Undo 0344. ORDER: roll the frontend back first; the newer build reads the column.
-- A card filed for its proposer's own shelf then fails when accepted, as before 0344.
ALTER TABLE "proposed_changes" DROP CONSTRAINT IF EXISTS "proposed_changes_own_shelf_of_proposer";
--> statement-breakpoint
ALTER TABLE "proposed_changes" DROP COLUMN IF EXISTS "own_shelf_of";
