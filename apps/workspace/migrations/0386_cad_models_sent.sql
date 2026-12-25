-- 0380: whether any computer of the office still sends a model to its project (ADR-0230).
--
-- A model lies in every project it was ever linked to, but a person's link
-- points at one of them, and only there do new versions land. Where no link
-- sends a model any more, its list must say that nothing new comes instead of
-- showing copying as on.
--
-- ## RLS
--
-- `cad_project_links` stays the person's own. Whether some link of the office
-- sends a model is read through one function: within the caller's
-- organization, only for the models asked about, and only which of them,
-- never whose link it is.
--
-- Locks: none; a function only.
CREATE OR REPLACE FUNCTION cad_models_sent(model_ids uuid[]) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT m.id
  FROM cad_models m
  JOIN cad_project_links l
    ON l.organization_id = m.organization_id AND l.model_id = m.id AND l.project_id = m.project_id
  WHERE m.organization_id = current_org() AND m.id = ANY(model_ids) AND l.shares IS TRUE
$$;
--> statement-breakpoint
COMMENT ON FUNCTION cad_models_sent(uuid[]) IS
  'Which of the given models of the current organization a link still sends new versions to (ADR-0230). Reads past the cad_project_links policy, and names no link.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION cad_models_sent(uuid[]) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION cad_models_sent(uuid[]) TO %I', rls_role('rw'));
END $$;
