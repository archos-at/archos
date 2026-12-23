-- 0368: whether the agent asks a person first or does what is safe and reports it.
--
-- `user_preferences.work_mode`: the person's own switch, beside `prefs` and not in it,
-- because any client may write that bag and only the person may set `report`.
--
-- `proposed_changes.decision_source`: who decided, the person on the card or their
-- standing yes (`mode`), set while the change runs. `decision_facts`: what code
-- established about the call, why it was asked, and what was measured afterwards.
-- Older rows were all decided by a person and stay null.
--
-- `cad_changes.take_back`: how far the CAD program could undo the change, as its
-- rehearsal said. Older rows were never asked, so they count as `not`.
--
-- Locks: ACCESS EXCLUSIVE for the catalog updates; the checks read their tables once.
ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "work_mode" text DEFAULT 'ask' NOT NULL;
--> statement-breakpoint
ALTER TABLE "user_preferences" DROP CONSTRAINT IF EXISTS "user_preferences_work_mode_known";
--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_work_mode_known" CHECK ("work_mode" IN ('ask', 'report'));
--> statement-breakpoint
ALTER TABLE "proposed_changes" ADD COLUMN IF NOT EXISTS "decision_source" text;
--> statement-breakpoint
ALTER TABLE "proposed_changes" ADD COLUMN IF NOT EXISTS "decision_facts" jsonb;
--> statement-breakpoint
ALTER TABLE "proposed_changes" DROP CONSTRAINT IF EXISTS "proposed_changes_decision_source_known";
--> statement-breakpoint
ALTER TABLE "proposed_changes" ADD CONSTRAINT "proposed_changes_decision_source_known"
  CHECK ("decision_source" IS NULL OR "decision_source" IN ('person', 'mode'));
--> statement-breakpoint
ALTER TABLE "proposed_changes" DROP CONSTRAINT IF EXISTS "proposed_changes_mode_states_facts";
--> statement-breakpoint
ALTER TABLE "proposed_changes" ADD CONSTRAINT "proposed_changes_mode_states_facts"
  CHECK ("decision_source" IS DISTINCT FROM 'mode' OR ("decision_facts" IS NOT NULL AND "kind" = 'operation' AND "origin_conversation_id" IS NOT NULL));
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "take_back" text DEFAULT 'not' NOT NULL;
--> statement-breakpoint
ALTER TABLE "cad_changes" DROP CONSTRAINT IF EXISTS "cad_changes_take_back_known";
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD CONSTRAINT "cad_changes_take_back_known" CHECK ("take_back" IN ('whole', 'partly', 'not'));
