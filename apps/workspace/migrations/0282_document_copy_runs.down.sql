-- Reverse 0282. ORDER: roll the frontend back first; the newer build reads and
-- writes this table from the copy-run routes and the `copy_items` and
-- `remove_copied_items` jobs.
--
-- Lossy: every run is forgotten, so its undo and its open name conflicts are no
-- longer offered; the copies a run made stay as ordinary documents. Queued jobs
-- find no row and end quietly.
DROP TABLE IF EXISTS "document_copy_runs";
