-- 0371: two things that were kept in the shared cache alone become columns.
--
-- `upload_batches.last_activity_at`: when the batch last took a file in, whatever became of the file. The upload sweep
-- reads it before it closes a batch as abandoned.
--
-- `document_quarantine_decisions.told_at`: when the reviewers of the held document were told. The sweep tells those
-- where it is null. The rows already there count as told: the default fills them as the column is added, without an
-- UPDATE, and is dropped again so that every new row starts untold.
--
-- Locks: ACCESS EXCLUSIVE on both tables for catalogue changes alone, no rewrite. The index is built on a table that
-- holds a week of decisions at most.
ALTER TABLE "upload_batches" ADD COLUMN IF NOT EXISTS "last_activity_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "document_quarantine_decisions" ADD COLUMN IF NOT EXISTS "told_at" timestamp with time zone DEFAULT now();
--> statement-breakpoint
ALTER TABLE "document_quarantine_decisions" ALTER COLUMN "told_at" DROP DEFAULT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_quarantine_decisions_untold_idx"
  ON "document_quarantine_decisions" ("decided_at")
  WHERE "told_at" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION document_quarantine_decisions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'audited_at' - 'told_at') IS DISTINCT FROM (to_jsonb(OLD) - 'audited_at' - 'told_at')
      OR (OLD.audited_at IS NOT NULL AND NEW.audited_at IS DISTINCT FROM OLD.audited_at)
      OR (OLD.told_at IS NOT NULL AND NEW.told_at IS DISTINCT FROM OLD.told_at)
      OR (NEW.audited_at IS NOT DISTINCT FROM OLD.audited_at AND NEW.told_at IS NOT DISTINCT FROM OLD.told_at) THEN
      RAISE EXCEPTION 'a quarantine decision is never changed, only marked audited once and told once'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'document_quarantine_decisions_immutable';
    END IF;
    RETURN NEW;
  END IF;
  -- `current_user` is the role after SET LOCAL ROLE: only the platform role
  -- (ADR-0041) deletes, a tenant session never does.
  IF current_user::text <> rls_role('platform') THEN
    RAISE EXCEPTION 'quarantine decisions are deleted only by the platform role'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'document_quarantine_decisions_immutable';
  END IF;
  RETURN OLD;
END
$$;
