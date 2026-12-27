-- 0344: a proposal records that it was filed for its proposer's own shelf (ADR-0193).
--
-- Set only when a turn of the person's own chat without a project, the shelf
-- admitted under the turn's signed decision, files a change on „Meine Ablage“
-- (`ownShelfOfProposal`). Accepted by that person, the applier's call reaches
-- their shelf (`applierOrigin`); accepted by anyone else, or without the record,
-- it reaches no one's. The CHECK keeps the record to the proposer's own shelf.
ALTER TABLE "proposed_changes" ADD COLUMN IF NOT EXISTS "own_shelf_of" text;
--> statement-breakpoint
ALTER TABLE "proposed_changes" DROP CONSTRAINT IF EXISTS "proposed_changes_own_shelf_of_proposer";
--> statement-breakpoint
ALTER TABLE "proposed_changes" ADD CONSTRAINT "proposed_changes_own_shelf_of_proposer"
  CHECK (
    "own_shelf_of" IS NULL
    OR ("own_shelf_of" = "on_behalf_of" AND "project_id" IS NULL AND "kind" = 'operation' AND "origin_conversation_id" IS NOT NULL)
  );
