-- 0368: what a running call waits for on the person's screen: `question`, `drawing`, or nothing; and
-- `highlighted`, whether colours of ours still lie over the drawing.
--
-- Locks: ACCESS EXCLUSIVE for the catalog update; one column is nullable, the other has a constant default,
-- so no row is rewritten.
ALTER TABLE "cad_instances" ADD COLUMN IF NOT EXISTS "waiting" text;
--> statement-breakpoint
ALTER TABLE "cad_instances" ADD COLUMN IF NOT EXISTS "highlighted" boolean DEFAULT false NOT NULL;
