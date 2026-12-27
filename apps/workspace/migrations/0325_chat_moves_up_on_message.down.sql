-- Undo 0325. The history then sorts by the last title or visibility change again.
DROP TRIGGER IF EXISTS conversation_touched_by_message ON "messages";
DROP FUNCTION IF EXISTS conversation_touched_by_message();
