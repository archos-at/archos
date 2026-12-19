-- Reverse 0327. ORDER: roll the frontend back first; the newer build reads and
-- writes both tables and resolves a run's look from them.
--
-- LOSSY: every office's and project's design system, its fonts, assets and
-- templates are deleted. Files fall back to the brand default.
DROP TABLE IF EXISTS "design_system_files";
DROP TABLE IF EXISTS "design_systems";
