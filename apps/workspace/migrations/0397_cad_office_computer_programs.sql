-- 0386: the office's list of computers also says which Archicad each computer runs (ADR-0230).
--
-- Each Archicad the connector serves reports its version into `cad_instances.cad_version`; the page
-- that tells the office what a computer reports names it, so the list shows it: `cad_versions`, the
-- distinct versions of the Archicads last seen on that computer.
--
-- ## RLS
--
-- As in 0376 and 0385: within the caller's organization, nothing unless the caller says it may manage
-- the office's people, and never a credential.
--
-- Locks: the function is dropped and created again in one transaction; no table is written.
DROP FUNCTION IF EXISTS cad_office_devices(boolean);
--> statement-breakpoint
CREATE FUNCTION cad_office_devices(may_manage_people boolean) RETURNS TABLE (
  id uuid, user_id text, name text, platform text, model text,
  connected_at timestamp with time zone, last_seen_at timestamp with time zone, version text, addon_version text, project_ids uuid[],
  cad_versions text[]
)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.id, d.user_id, d.name, d.platform, d.model, d.connected_at, d.last_seen_at, d.connector_version, d.addon_version,
    ARRAY(
      SELECT DISTINCT l.project_id
      FROM cad_instances i
      JOIN cad_project_links l
        ON l.organization_id = i.organization_id AND l.user_id = i.user_id AND l.project_key = i.project_key
      WHERE i.device_id = d.id
    ),
    ARRAY(SELECT DISTINCT i.cad_version FROM cad_instances i WHERE i.device_id = d.id ORDER BY i.cad_version)
  FROM cad_devices d
  WHERE may_manage_people AND d.organization_id = current_org() AND d.credential = 'token'
$$;
--> statement-breakpoint
COMMENT ON FUNCTION cad_office_devices(boolean) IS
  'The connected computers of the current organization, without credentials, for a caller who may manage its people (ADR-0230). Reads past the cad_devices policy.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION cad_office_devices(boolean) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION cad_office_devices(boolean) TO %I', rls_role('rw'));
END $$;
