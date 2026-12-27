-- Reverse 0386. ORDER: roll the frontend back first; the newer build reads `cad_versions` from the function.
DROP FUNCTION IF EXISTS cad_office_devices(boolean);
CREATE FUNCTION cad_office_devices(may_manage_people boolean) RETURNS TABLE (
  id uuid, user_id text, name text, platform text, model text,
  connected_at timestamp with time zone, last_seen_at timestamp with time zone, version text, addon_version text, project_ids uuid[]
)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.id, d.user_id, d.name, d.platform, d.model, d.connected_at, d.last_seen_at, d.connector_version, d.addon_version,
    ARRAY(
      SELECT DISTINCT l.project_id
      FROM cad_instances i
      JOIN cad_project_links l
        ON l.organization_id = i.organization_id AND l.user_id = i.user_id AND l.project_key = i.project_key
      WHERE i.device_id = d.id
    )
  FROM cad_devices d
  WHERE may_manage_people AND d.organization_id = current_org() AND d.credential = 'token'
$$;
REVOKE ALL ON FUNCTION cad_office_devices(boolean) FROM PUBLIC;
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION cad_office_devices(boolean) TO %I', rls_role('rw'));
END $$;
