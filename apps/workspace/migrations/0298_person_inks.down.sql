-- Reverse 0298. ORDER: roll the frontend back first; the newer builds read and
-- assign inks.
--
-- LOSSY: every person's ink is deleted. Applying 0298 again assigns them anew,
-- in the order the directory and the guests are read then, which need not give
-- anyone the ink they had.
DROP TABLE IF EXISTS "person_inks";
