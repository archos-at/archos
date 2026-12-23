-- 0365: what a person decided about a change to the open model, and what can be taken back.
--
-- `cad_changes` knew only previewed and applied. New columns say why a change was proposed, what
-- it runs into (`cautions`) and what it leaves out, which elements the person took out before applying, that a newer preview
-- replaced it, that the person dismissed it or the agent withdrew it, and which change took which back. `undo_steps`
-- holds the raw former values of the elements its commands modify; NULL means they are not known.
-- `take_back` says how far the undo of the CAD program gives everything back, `stays` what would remain, in words
-- for a person, `trail` the names of its steps on the undo list and short marks of its elements before and after.
-- `unrehearsed` are the steps the CAD program could not try out, each with what the person is told instead.
-- `picture` is the plan and the wall builds its card draws; NULL where the machine sent none.
-- `cad_showings.plan` is the same plan of what an answer showed.
--
-- Locks: ACCESS EXCLUSIVE on both tables for the catalog update; every default is constant, so no
-- row is rewritten, and the check reads the table once.
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "picture" jsonb;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "rehearsed" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "outdated_zones" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "unrehearsed" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "take_back" text DEFAULT 'not' NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" DROP CONSTRAINT IF EXISTS "cad_changes_take_back_known";
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD CONSTRAINT "cad_changes_take_back_known" CHECK ("take_back" IN ('whole', 'partly', 'not'));
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "stays" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "trail" jsonb;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "reason" text;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "cautions" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "left_out" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "left_out_rows" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "undo_steps" jsonb;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "conversation_id" text;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "superseded_by" uuid;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "dismissed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "withdrawn_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "revert_of" uuid;
--> statement-breakpoint
ALTER TABLE "cad_showings" ADD COLUMN IF NOT EXISTS "plan" jsonb;
