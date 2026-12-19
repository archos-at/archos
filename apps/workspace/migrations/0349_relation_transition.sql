-- 0349: what a binding relation that starts a new edition in a place says of
-- procedures pending on its first day: they keep the earlier edition, they take
-- the new one, or the act that made the change sets no rule; `provision` names
-- where it says so. The wire checks its shape and that only a makes_binding
-- carries it; the SQL holds only the object, absent for every relation until now.
--
-- A column on a table that already carries its policies (0202, 0205);
-- revisions stay append-only, so a rule changes by a new revision.
ALTER TABLE "knowledge_relation_revisions" ADD COLUMN IF NOT EXISTS "transition" jsonb;
