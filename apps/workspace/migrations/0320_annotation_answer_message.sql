-- 0320: an Anmerkung remembers the answer it was set from, so one answer is
-- set once on a document.
--
-- ## What was missing
--
-- „Als Anmerkung“ under an answer sets the answer's point on the plan it was
-- about. Nothing tied the new Anmerkung to that answer: a second click, a
-- second tab or a retried request set it again under a new number, and the
-- answer could not say it was already on the plan.
--
-- ## The column and what holds it
--
-- `answer_message_id`: the answer (`messages.id`) the Anmerkung was set from;
-- null for every other Anmerkung. `ON DELETE SET NULL`: deleting the
-- conversation leaves the Anmerkung standing without its link. Unique per
-- document where set, so a second set, whatever raced it, is refused by the
-- index (409 with the Anmerkung already set) rather than by a service that
-- remembered to look. The same answer may still be set on another document it
-- names.
--
-- ## Locks
--
-- The runner applies this file in one transaction (0064), so every lock below
-- is held until it commits: the new column's, the key's on both
-- `document_annotations` and `messages`, and the unique index's build. The
-- key's check of existing rows scans `document_annotations` and finds only
-- nulls; the index build reads the table once. Writes to both tables wait for
-- those two scans, which is why the key is not split into NOT VALID and
-- VALIDATE: inside one transaction that split would hold the same locks.
--
-- ## RLS
--
-- No new table: `document_annotations` is under `grid_secure_table` since
-- 0138, and a column inherits its table's policy.

ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "answer_message_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_answer_message_fkey";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_answer_message_fkey"
  FOREIGN KEY ("answer_message_id") REFERENCES "messages"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_annotations_answer_message"
  ON "document_annotations" ("document_id", "answer_message_id") WHERE "answer_message_id" IS NOT NULL;
