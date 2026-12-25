-- 0355: a chat records that ARCHOS started it, not the person it belongs to (KAN-91).
--
-- A task run, a mark or reply that wakes the agent on a document, and a question
-- another agent puts through the API each open a chat in the person's name. The
-- chat list shows those apart from the chats the person began, so the row says
-- which it is. Set once, at creation.
--
-- Existing rows are told apart by what opened them: the task they belong to, the
-- ask that names them, or, for a document's thread, a first message that carries
-- the trigger of a wake. A task's own chat keeps the flag when the task is deleted.
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "started_by_agent" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "conversations" c
   SET "started_by_agent" = true
 WHERE c."job_id" IS NOT NULL
    OR EXISTS (SELECT 1 FROM "agent_asks" a WHERE a."conversation_id" = c."id")
    OR (
      c."subject_resource_type" = 'document'
      AND (
        SELECT m."metadata" -> 'trigger' IS NOT NULL
          FROM "messages" m
         WHERE m."conversation_id" = c."id"
         ORDER BY m."created_at", m."id"
         LIMIT 1
      )
    );
--> statement-breakpoint
COMMENT ON COLUMN "conversations"."started_by_agent" IS
  'True when a task run, a wake on a document or another agent''s question opened the chat, not the person in created_by (migration 0355). The chat list shows these apart.';
