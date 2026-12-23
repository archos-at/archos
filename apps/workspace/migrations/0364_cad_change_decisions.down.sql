-- Reverse 0363. Lossy: why a change was proposed, what was left out, dismissed, replaced or taken
-- back goes with the columns. The changes and their outcomes stay.
ALTER TABLE "cad_changes"
  DROP COLUMN IF EXISTS "revert_of",
  DROP COLUMN IF EXISTS "withdrawn_at",
  DROP COLUMN IF EXISTS "dismissed_at",
  DROP COLUMN IF EXISTS "superseded_by",
  DROP COLUMN IF EXISTS "conversation_id",
  DROP COLUMN IF EXISTS "undo_steps",
  DROP COLUMN IF EXISTS "left_out_rows",
  DROP COLUMN IF EXISTS "left_out",
  DROP COLUMN IF EXISTS "cautions",
  DROP COLUMN IF EXISTS "reason",
  DROP COLUMN IF EXISTS "outdated_zones",
  DROP COLUMN IF EXISTS "trail",
  DROP COLUMN IF EXISTS "stays",
  DROP COLUMN IF EXISTS "take_back",
  DROP COLUMN IF EXISTS "unrehearsed",
  DROP COLUMN IF EXISTS "rehearsed",
  DROP COLUMN IF EXISTS "picture";
--> statement-breakpoint
ALTER TABLE "cad_showings" DROP COLUMN IF EXISTS "plan";
