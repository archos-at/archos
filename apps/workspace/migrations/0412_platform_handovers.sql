-- 0412: a platform operator hands a confirmation over to their own agent (ADR-0237).
--
-- `platform_handovers`: one row per person and act they handed over. No row, which is
-- everybody's start, keeps asking. Taking it back deletes the row; the audit log keeps both.
--
-- `knowledge_release_moves.decision_source` takes `handed_over`, for a publish only: a
-- rollback stays the person's own, and so do approvals, whose CHECK does not change.
--
-- Locks: one new, empty table; a CHECK swapped on `knowledge_release_moves`, which is
-- platform data of a few thousand rows.
CREATE TABLE IF NOT EXISTS "platform_handovers" (
  "user_id" text NOT NULL,
  "act" text NOT NULL,
  "handed_over_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT platform_handovers_pkey PRIMARY KEY ("user_id", "act"),
  CONSTRAINT platform_handovers_act_known CHECK ("act" IN ('fleet_settings', 'knowledge_publish'))
);
--> statement-breakpoint
SELECT secure_platform_table('platform_handovers');
--> statement-breakpoint
ALTER TABLE "knowledge_release_moves" DROP CONSTRAINT IF EXISTS knowledge_release_moves_source_known;
--> statement-breakpoint
ALTER TABLE "knowledge_release_moves" ADD CONSTRAINT knowledge_release_moves_source_known
  CHECK ("decision_source" IN ('app', 'elicitation', 'carried', 'handed_over'));
--> statement-breakpoint
ALTER TABLE "knowledge_release_moves" DROP CONSTRAINT IF EXISTS knowledge_release_moves_handed_over_publishes;
--> statement-breakpoint
ALTER TABLE "knowledge_release_moves" ADD CONSTRAINT knowledge_release_moves_handed_over_publishes
  CHECK ("decision_source" <> 'handed_over' OR "action" = 'publish');
