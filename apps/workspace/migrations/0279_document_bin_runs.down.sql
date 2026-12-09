-- Reverse 0279. ORDER: roll the frontend back first; the newer build reads and
-- writes this table from the bin-run routes and the `bin_documents` and
-- `restore_binned_documents` jobs.
--
-- Lossy: every run is forgotten, so its undo is no longer offered; each binned
-- file stays restorable from the Papierkorb. Queued jobs find no row and end quietly.
DROP TABLE IF EXISTS "document_bin_runs";
