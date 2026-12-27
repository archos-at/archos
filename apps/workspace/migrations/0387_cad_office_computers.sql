-- 0373: whoever manages an office's people sees every computer connected to it (ADR-0230).
--
-- `cad_devices.model`: what the maker calls the machine, so that a person tells
-- two of them apart without knowing their network names.
--
-- ## RLS
--
-- `cad_devices` stays the person's own. The office's list is read through one
-- function: within the caller's organization, nothing unless the caller says it
-- may manage the office's people, and never a credential. Ending a machine then
-- runs as the machine's person.
--
-- `cad_models.copying_since`: when copying was last switched on, for the office
-- to read. Models there already were copied since they came.
--
-- Locks: ACCESS EXCLUSIVE for the catalog update; only the few rows of `cad_models` are written.
ALTER TABLE "cad_devices" ADD COLUMN IF NOT EXISTS "model" text;
--> statement-breakpoint
ALTER TABLE "cad_models" ADD COLUMN IF NOT EXISTS "copying_since" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
UPDATE "cad_models" SET "copying_since" = "created_at" WHERE "copying_since" > "created_at";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION cad_office_devices(may_manage_people boolean) RETURNS TABLE (
  id uuid, user_id text, name text, platform text, model text,
  connected_at timestamp with time zone, last_seen_at timestamp with time zone, version text, project_ids uuid[]
)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.id, d.user_id, d.name, d.platform, d.model, d.connected_at, d.last_seen_at, d.connector_version,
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
--> statement-breakpoint
COMMENT ON FUNCTION cad_office_devices(boolean) IS
  'The connected computers of the current organization, without credentials, for a caller who may manage its people (ADR-0230). Reads past the cad_devices policy.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION cad_office_devices(boolean) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION cad_office_devices(boolean) TO %I', rls_role('rw'));
END $$;
