-- Reverse 0414. ORDER: roll the frontend back first; the newer build writes `handed_over`.
--
-- LOSSY: who handed over what goes, so everybody is asked again. Release moves written
-- as `handed_over` stay; the restored CHECK is NOT VALID and holds only new rows.
ALTER TABLE "knowledge_release_moves" DROP CONSTRAINT IF EXISTS knowledge_release_moves_handed_over_publishes;
--> statement-breakpoint
ALTER TABLE "knowledge_release_moves" DROP CONSTRAINT IF EXISTS knowledge_release_moves_source_known;
--> statement-breakpoint
ALTER TABLE "knowledge_release_moves" ADD CONSTRAINT knowledge_release_moves_source_known
  CHECK ("decision_source" IN ('app', 'elicitation', 'carried')) NOT VALID;
--> statement-breakpoint
DROP TABLE IF EXISTS "platform_handovers";
