-- Reverse 0289. ORDER: roll the frontend back first; the newer build reads and
-- writes this table from the site photo check and the mark's view.
--
-- Lossy: every link from a mark to a site photo is forgotten. The photos and
-- the marks stay.
DROP TABLE IF EXISTS "mark_site_photos";
