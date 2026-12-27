-- 0379: somebody says that a decision is over, and a decision names its exception.
--
-- Whoever may not end a decision could only tell its confirmer by mail. Now the
-- report stands on the row until that person ends the decision or says that it
-- still holds. A pair in `project_decision_pairs` holds side by side, the timber
-- on the ground floor and the panels above it; it is stored once, smaller id first.
--
-- Locks: ACCESS EXCLUSIVE on the two small tables of 0378 for the checks.
ALTER TABLE "project_decisions"
  ADD COLUMN IF NOT EXISTS "over_said_by" text,
  ADD COLUMN IF NOT EXISTS "over_said_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "over_note" text,
  ADD COLUMN IF NOT EXISTS "over_asked_user_id" text;
--> statement-breakpoint
ALTER TABLE "project_decisions"
  DROP CONSTRAINT IF EXISTS project_decisions_over_while_confirmed,
  ADD CONSTRAINT project_decisions_over_while_confirmed CHECK (
    num_nonnulls("over_said_by", "over_said_at", "over_asked_user_id") IN (0, 3)
    AND ("over_said_by" IS NULL OR "status" = 'confirmed')
    AND ("over_note" IS NULL OR ("over_said_by" IS NOT NULL AND char_length("over_note") <= 200))
  );
--> statement-breakpoint
ALTER TABLE "project_decision_events"
  DROP CONSTRAINT IF EXISTS project_decision_events_act_known,
  ADD CONSTRAINT project_decision_events_act_known
    CHECK ("act" IN ('recorded', 'corrected', 'decided', 'confirmed', 'passed_on', 'denied', 'outdated', 'returned', 'taken_back', 'held_again', 'said_over', 'still_holds', 'replaces_set', 'beside_set', 'attachments_set')),
  DROP CONSTRAINT IF EXISTS project_decision_events_agent_never_answers,
  ADD CONSTRAINT project_decision_events_agent_never_answers
    CHECK (NOT ("decision_source" = 'agent' AND "act" IN ('confirmed', 'passed_on', 'denied', 'outdated', 'returned', 'taken_back', 'held_again', 'said_over', 'still_holds')));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_decision_pairs" (
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "decision_id" uuid NOT NULL,
  "beside_id" uuid NOT NULL,
  CONSTRAINT project_decision_pairs_pkey PRIMARY KEY ("decision_id", "beside_id"),
  CONSTRAINT project_decision_pairs_decision_fk
    FOREIGN KEY ("decision_id", "project_id", "organization_id")
    REFERENCES "project_decisions"("id", "project_id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_decision_pairs_beside_fk
    FOREIGN KEY ("beside_id", "project_id", "organization_id")
    REFERENCES "project_decisions"("id", "project_id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_decision_pairs_stored_once CHECK ("decision_id" < "beside_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_pairs_beside" ON "project_decision_pairs" ("beside_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_pairs_organization_id" ON "project_decision_pairs" ("organization_id");
--> statement-breakpoint
SELECT secure_table('project_decision_pairs', 'organization_id = current_org()');
