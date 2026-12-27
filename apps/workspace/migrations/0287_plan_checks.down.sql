-- Reverse 0287. ORDER: roll the frontend back first; the newer build reads and
-- writes these tables from the plan check routes, its view and its chat card.
--
-- Lossy: every plan check, its check points and its coverage are forgotten. Its
-- findings stay: they are annotations, and only the link to the check goes.
DROP TABLE IF EXISTS "plan_check_findings";
DROP TABLE IF EXISTS "plan_check_points";
DROP TABLE IF EXISTS "plan_check_documents";
DROP TABLE IF EXISTS "plan_checks";
