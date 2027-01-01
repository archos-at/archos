-- Reverse 0421. ORDER: roll the frontend back first; the newer build reads this table.
--
-- LOSSY: people with an open invitation join the office without the projects chosen for
-- them, and have to be added by hand.
DROP TABLE IF EXISTS "invitation_projects";
