-- Reverse 0296. ORDER: roll the frontend and the agent back first; the newer
-- builds read and write the sorting when a drawing's symbols are counted.
--
-- LOSSY: every stored sorting is deleted. Nothing else references the rows,
-- and the agent sorts a page again (30 to 60 seconds) the next time it counts
-- on it.
DROP TABLE IF EXISTS "drawing_symbol_group_kinds";
DROP TABLE IF EXISTS "drawing_symbol_groups";
DROP TABLE IF EXISTS "drawing_symbol_kinds";
