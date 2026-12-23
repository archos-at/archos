-- 0368: the steps of a change to an open model that the CAD program could not rehearse, each with what the person is told instead.
--
-- Locks: ACCESS EXCLUSIVE for the catalog update only; the default is constant, so no row is rewritten.
ALTER TABLE "cad_changes" ADD COLUMN IF NOT EXISTS "unrehearsed" jsonb DEFAULT '[]'::jsonb NOT NULL;
