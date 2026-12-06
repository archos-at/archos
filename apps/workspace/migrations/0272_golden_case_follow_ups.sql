-- 0272: a golden case can be a conversation (ADR-0165, amendment "a golden
-- case can be a conversation").
--
-- ## What was missing
--
-- Every golden case was one question, so the golden run measured question ->
-- answer and nothing else: not a follow-up that leans on the answer before it,
-- a correction by the person, a figure reused turns later, or a draft built on
-- earlier results. The chat agent is being rebuilt, and its multi-turn quality
-- had no measure to hold before and after.
--
-- ## The shape
--
-- - `knowledge_golden_case_revisions.follow_ups`: the later turns of the case,
--   each its own question, expectations and must-nots, asked in order in the
--   conversation of the first. Empty for a single question, which every case
--   written before this is and stays.
-- - `knowledge_golden_run_cases.turns`: each settled turn of a case being run,
--   in order, with its checks, verdict, ask, trace, seconds and cost. A run
--   asks turn k+1 only once turn k is in this list; the row's `ask_id` is the
--   ask of the newest turn.
--
-- Expand-only: two columns with defaults; no row changes meaning.

ALTER TABLE "knowledge_golden_case_revisions" ADD COLUMN IF NOT EXISTS "follow_ups" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "knowledge_golden_case_revisions" DROP CONSTRAINT IF EXISTS knowledge_golden_case_revisions_follow_ups_array;
--> statement-breakpoint
ALTER TABLE "knowledge_golden_case_revisions" ADD CONSTRAINT knowledge_golden_case_revisions_follow_ups_array
  CHECK (jsonb_typeof("follow_ups") = 'array' AND jsonb_array_length("follow_ups") <= 11);
--> statement-breakpoint
ALTER TABLE "knowledge_golden_run_cases" ADD COLUMN IF NOT EXISTS "turns" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "knowledge_golden_run_cases" DROP CONSTRAINT IF EXISTS knowledge_golden_run_cases_turns_array;
--> statement-breakpoint
ALTER TABLE "knowledge_golden_run_cases" ADD CONSTRAINT knowledge_golden_run_cases_turns_array
  CHECK (jsonb_typeof("turns") = 'array' AND jsonb_array_length("turns") <= 12);
