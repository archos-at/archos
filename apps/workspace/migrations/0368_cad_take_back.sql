-- 0368: how a change to an open model can be taken back.
--
-- `cad_changes.take_back`: how far the undo of the CAD program gives everything back.
-- `stays`: what would remain, in words for a person. `trail`: the names of its steps on
-- the undo list and short marks of its elements before and after. Older rows know
-- neither, so they count as `not`.
--
-- Locks: ACCESS EXCLUSIVE for the catalog updates; the defaults are constant, and the check reads the table once.
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "take_back" text DEFAULT 'not' NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" DROP CONSTRAINT IF EXISTS "cad_changes_take_back_known";
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD CONSTRAINT "cad_changes_take_back_known" CHECK ("take_back" IN ('whole', 'partly', 'not'));
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "stays" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "trail" jsonb;
