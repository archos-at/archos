-- Reverse 0425. ORDER: roll the frontend back first; the newer build reads and writes this table.
--
-- Lossy: a copy that runs ends where it is, and nothing offers to go on with it. Every copy it made
-- stays as an ordinary document. Queued jobs find no row and end quietly.
DROP TABLE IF EXISTS "file_server_keep_runs";
