-- Reverse 0343. ORDER: roll the frontend back first; the newer build writes a
-- row for every upload link it mints and refuses a PUT without one.
--
-- LOSSY: the record of open upload links is dropped. Bytes staged by a link and
-- never filed stay under `upload.<userId>` until someone forgets them.
DROP TABLE IF EXISTS "upload_link_stagings";
