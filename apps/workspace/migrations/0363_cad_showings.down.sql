-- Reverse 0362. ORDER: roll the frontend back first; the newer build writes a
-- row whenever the agent highlights elements.
--
-- Lossy: earlier answers can no longer show their elements again.
DROP TABLE IF EXISTS "cad_showings";
