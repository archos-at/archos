-- 0325: a chat moves to the top of the history when a message is written in it (#2557).
--
-- The history sorts by `conversations.updated_at`, which only a new title or a
-- change of visibility moved forward, so the chat last written in often stood
-- far down the list. Every writer of `messages` (a turn, an agent run, a wake,
-- an agent's question) now moves its chat's `updated_at` forward, whichever
-- code path wrote it. Runs as the writer: a chat it cannot see is not touched.
--
-- Idempotent: the function is replaced, the trigger dropped and created by name.
CREATE OR REPLACE FUNCTION conversation_touched_by_message() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE "conversations" c
     SET "updated_at" = now()
   WHERE c."id" IN (SELECT DISTINCT n."conversation_id" FROM written n)
     AND c."updated_at" < now();
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS conversation_touched_by_message ON "messages";
--> statement-breakpoint
CREATE TRIGGER conversation_touched_by_message
  AFTER INSERT ON "messages"
  REFERENCING NEW TABLE AS written
  FOR EACH STATEMENT EXECUTE FUNCTION conversation_touched_by_message();
