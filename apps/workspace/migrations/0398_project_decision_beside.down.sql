-- Reverse 0379. Lossy: open reports that a decision is over and all pairs go; the
-- history keeps its rows, so the older checks bind only what is written from now on.
DROP TABLE IF EXISTS "project_decision_pairs";
--> statement-breakpoint
ALTER TABLE "project_decision_events"
  DROP CONSTRAINT IF EXISTS project_decision_events_act_known,
  ADD CONSTRAINT project_decision_events_act_known
    CHECK ("act" IN ('recorded', 'corrected', 'decided', 'confirmed', 'passed_on', 'denied', 'outdated', 'returned', 'taken_back', 'held_again', 'replaces_set', 'attachments_set')) NOT VALID,
  DROP CONSTRAINT IF EXISTS project_decision_events_agent_never_answers,
  ADD CONSTRAINT project_decision_events_agent_never_answers
    CHECK (NOT ("decision_source" = 'agent' AND "act" IN ('confirmed', 'passed_on', 'denied', 'outdated', 'returned', 'taken_back', 'held_again')));
--> statement-breakpoint
ALTER TABLE "project_decisions"
  DROP CONSTRAINT IF EXISTS project_decisions_over_while_confirmed,
  DROP COLUMN IF EXISTS "over_said_by",
  DROP COLUMN IF EXISTS "over_said_at",
  DROP COLUMN IF EXISTS "over_note",
  DROP COLUMN IF EXISTS "over_asked_user_id";
