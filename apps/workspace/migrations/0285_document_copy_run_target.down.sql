-- Reverse 0285. ORDER: roll the frontend back first; the newer build writes the
-- target shelf of every copy run and reads it in the `copy_items` and
-- `remove_copied_items` jobs.
--
-- Lossy: a run that copied into another shelf forgets it, so the older build
-- reads it as a copy within its source shelf: its undo leaves the copies on
-- the target shelf as ordinary documents.
ALTER TABLE "document_copy_runs" DROP CONSTRAINT IF EXISTS document_copy_runs_target_owner_check;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" DROP CONSTRAINT IF EXISTS document_copy_runs_target_scope_check;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" DROP CONSTRAINT IF EXISTS document_copy_runs_target_project_fkey;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" DROP COLUMN IF EXISTS "target_project_id";
--> statement-breakpoint
ALTER TABLE "document_copy_runs" DROP COLUMN IF EXISTS "target_scope";
--> statement-breakpoint
COMMENT ON TABLE "document_copy_runs" IS
  'A copy of one or several files into a folder of the same shelf and its undo, worked by the BFF jobs copy_items and remove_copied_items. Ids, names and refusal codes only.';
