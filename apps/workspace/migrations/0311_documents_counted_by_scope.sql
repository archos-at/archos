-- 0311: how many documents an organization keeps per shelf, personal shelves
-- included, as totals (ADR-0193 rule 1).
--
-- ## Why
--
-- The storage page and the quota count every shelf of the organization. A
-- personal shelf is readable by its owner alone, so a plain SELECT under
-- row-level security counts only the reader's own. `organization_storage_by_scope()`
-- (migration 0263) answered that with totals and no rows; it also summed the
-- stored bytes, by comparing `storage_key` columns. The bytes are the file
-- service's now (`GET /v1/usage`), and the key columns go in the migration
-- that makes `file_id` NOT NULL. A SQL function's body is not a dependency of
-- the columns it reads, so that DROP COLUMN would succeed and the function
-- would fail at its next call. The count therefore gets its own function,
-- which reads no key.
--
-- ## Existing rows
--
-- None is read or rewritten at migration time. `organization_storage_by_scope()`
-- stays for web app pods of the release before this one, which still call it
-- during the rollout; the migration that drops the key columns drops it too.
CREATE OR REPLACE FUNCTION organization_documents_by_scope()
  RETURNS TABLE (scope text, documents bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.scope, count(*)::bigint FROM documents d WHERE d.organization_id = current_org() GROUP BY d.scope
$$;
--> statement-breakpoint
COMMENT ON FUNCTION organization_documents_by_scope() IS
  'How many documents the organization keeps per shelf, personal shelves included, for the storage page: totals only, never a row (ADR-0193).';
--> statement-breakpoint
REVOKE ALL ON FUNCTION organization_documents_by_scope() FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION organization_documents_by_scope() TO %I, %I', rls_role('rw'), rls_role('platform'));
END $$;
