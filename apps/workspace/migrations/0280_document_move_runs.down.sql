-- Reverse 0280. ORDER: roll the frontend back first; the newer build reads and
-- writes this table from the move-run routes and the `move_items` and
-- `return_moved_items` jobs.
--
-- Lossy: every run is forgotten, so its undo and its open name conflicts are no
-- longer offered; what a run moved stays where it was moved. Queued jobs find no
-- row and end quietly.
DROP TABLE IF EXISTS "document_move_runs";
