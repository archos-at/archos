-- Reverse 0366. ORDER: roll the frontend back first; the newer build writes the columns with every sync.
ALTER TABLE "cad_instances" DROP COLUMN IF EXISTS "highlighted";
--> statement-breakpoint
ALTER TABLE "cad_instances" DROP COLUMN IF EXISTS "waiting";
