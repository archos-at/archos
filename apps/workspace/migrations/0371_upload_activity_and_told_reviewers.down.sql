\set ON_ERROR_STOP on
-- Reverse 0371.
--
-- LOSSY: an open upload loses when it last took a file in, so the sweep judges it by its documents alone, and which
-- reviewers were still to be told is forgotten.
CREATE OR REPLACE FUNCTION document_quarantine_decisions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.audited_at IS NOT NULL
      OR NEW.audited_at IS NULL
      OR (to_jsonb(NEW) - 'audited_at') IS DISTINCT FROM (to_jsonb(OLD) - 'audited_at') THEN
      RAISE EXCEPTION 'a quarantine decision is never changed, only marked audited once'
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
--> statement-breakpoint
DROP INDEX IF EXISTS "document_quarantine_decisions_untold_idx";
--> statement-breakpoint
ALTER TABLE "document_quarantine_decisions" DROP COLUMN IF EXISTS "told_at";
--> statement-breakpoint
ALTER TABLE "upload_batches" DROP COLUMN IF EXISTS "last_activity_at";
