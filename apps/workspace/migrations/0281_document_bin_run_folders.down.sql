-- Reverse 0281. ORDER: roll the frontend back first; the newer build writes
-- these columns from the bin-run routes and the `bin_documents` and
-- `restore_binned_documents` jobs.
--
-- Lossy: a run forgets which folders it binned, so its undo restores only its
-- files; each binned folder stays restorable from the Papierkorb.
ALTER TABLE "document_bin_runs" DROP CONSTRAINT IF EXISTS document_bin_runs_folder_lists_bounded;
--> statement-breakpoint
ALTER TABLE "document_bin_runs"
  DROP COLUMN IF EXISTS "folder_ids",
  DROP COLUMN IF EXISTS "binned_folder_ids",
  DROP COLUMN IF EXISTS "folder_refusals",
  DROP COLUMN IF EXISTS "restored_folder_ids",
  DROP COLUMN IF EXISTS "folder_restore_failures";
