-- 0281: document_bin_runs also take the folders of a selection. Each folder goes
-- through the single folder delete (to the bin on a project and the
-- Bürobibliothek, for good on Meine Ablage) before the run's files, and the undo
-- restores it through the single folder restore. Ids and refusal codes only; the
-- lists are bounded like the run's file lists.
ALTER TABLE "document_bin_runs"
  ADD COLUMN IF NOT EXISTS "folder_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "binned_folder_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "folder_refusals" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "restored_folder_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "folder_restore_failures" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "document_bin_runs" DROP CONSTRAINT IF EXISTS document_bin_runs_folder_lists_bounded;
--> statement-breakpoint
ALTER TABLE "document_bin_runs" ADD CONSTRAINT document_bin_runs_folder_lists_bounded
  CHECK (
    jsonb_array_length("folder_ids") <= 1000
    AND jsonb_array_length("binned_folder_ids") <= 1000
    AND jsonb_array_length("folder_refusals") <= 1000
    AND jsonb_array_length("restored_folder_ids") <= 1000
    AND jsonb_array_length("folder_restore_failures") <= 1000
  );
