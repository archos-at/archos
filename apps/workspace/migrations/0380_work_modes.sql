-- 0380: whether the agent asks a person first or does what is safe and reports it.
--
-- `work_modes`: the person's own switch in one organization. No row means `ask`.
-- `since` is when it was last set: what went otherwise than announced counts from there.
--
-- `proposed_changes.decision_source`: who decided, the person on the card or the
-- person's standing yes (`mode`). It is set while the change runs. `decision_facts`
-- holds what was established about the call in code, why the person was asked, and
-- what was measured afterwards. Older rows were all decided by a person and stay null.
--
-- `cad_changes.take_back`: how far the CAD program could undo the change, as its
-- rehearsal said. Older rows were never asked, so they count as `not`.
-- `cad_changes.decided_through`: the same as `decision_source`, for the change itself.
--
-- ## RLS
--
-- `work_modes` is read and written by its person alone.
--
-- Locks: ACCESS EXCLUSIVE for the catalog updates; the checks read `proposed_changes` once.
CREATE TABLE IF NOT EXISTS "work_modes" (
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "mode" text NOT NULL,
  "since" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("organization_id", "user_id"),
  CONSTRAINT work_modes_mode_known CHECK ("mode" IN ('ask', 'report'))
);
--> statement-breakpoint
SELECT secure_table('work_modes', 'organization_id = current_org() AND user_id = current_user_id()');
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
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "decided_through" text;
--> statement-breakpoint
ALTER TABLE "cad_changes" DROP CONSTRAINT IF EXISTS "cad_changes_take_back_known";
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD CONSTRAINT "cad_changes_take_back_known" CHECK ("take_back" IN ('whole', 'partly', 'not'));
--> statement-breakpoint
ALTER TABLE "cad_changes" DROP CONSTRAINT IF EXISTS "cad_changes_decided_through_known";
--> statement-breakpoint
ALTER TABLE "cad_changes" ADD CONSTRAINT "cad_changes_decided_through_known" CHECK ("decided_through" IN ('person', 'mode'));
