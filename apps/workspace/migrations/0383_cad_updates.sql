-- 0383: computers whose connector updates itself (ADR-0230).
--
-- `cad_release_versions`: what the platform says of one version of the connector, for every office alike.
-- `share` is the percentage of computers it is offered to, each computer always in or out the same way;
-- a version without a row goes to all of them. `withdrawn_at` takes a version back for good: it is never
-- offered again, and a computer that runs it goes back to the version its installer brought.
--
-- `cad_devices.updates_by`: what the office's IT set for the computer, as its connector says
-- (`automatic`, `notify`, `off`); nothing for a connector that does not say.
--
-- `cad_device_updates`: what the connector of a computer told of an update, once for each version,
-- part, outcome and reason (`''` for none), with the version the computer ran when it was told.
--
-- ## RLS
--
-- `cad_release_versions` is the platform's: every session reads it, only the platform role writes it.
-- `cad_device_updates` stays the person's own, as the computer does. The office reads the newest of each
-- computer through one function: within the caller's organization, nothing unless the caller says it may
-- manage the office's people.
--
-- Locks: two new, empty tables; a nullable column added to `cad_devices`.
CREATE TABLE IF NOT EXISTS "cad_release_versions" (
  "version" text PRIMARY KEY NOT NULL,
  "share" smallint,
  "withdrawn_at" timestamp with time zone,
  "withdrawn_reason" text,
  "updated_by" text NOT NULL,
  "updated_by_email" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT cad_release_versions_version_shape CHECK ("version" ~ '^[0-9]{1,9}(\.[0-9]{1,9}){1,3}$'),
  CONSTRAINT cad_release_versions_share_range CHECK ("share" IS NULL OR "share" BETWEEN 0 AND 100),
  CONSTRAINT cad_release_versions_withdrawn_says_why CHECK (("withdrawn_at" IS NULL) = ("withdrawn_reason" IS NULL)),
  CONSTRAINT cad_release_versions_reason_length CHECK ("withdrawn_reason" IS NULL OR char_length("withdrawn_reason") BETWEEN 1 AND 500)
);
--> statement-breakpoint
SELECT secure_platform_table('cad_release_versions');
--> statement-breakpoint
ALTER TABLE "cad_devices" ADD COLUMN IF NOT EXISTS "updates_by" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cad_device_updates" (
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "device_id" uuid NOT NULL,
  "version" text NOT NULL,
  "part" text NOT NULL,
  "outcome" text NOT NULL,
  "reason" text DEFAULT '' NOT NULL,
  "from_version" text,
  "happened_at" timestamp with time zone NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT cad_device_updates_pk PRIMARY KEY ("device_id", "version", "part", "outcome", "reason"),
  CONSTRAINT cad_device_updates_device_fk FOREIGN KEY ("device_id") REFERENCES "cad_devices"("id") ON DELETE CASCADE,
  CONSTRAINT cad_device_updates_part_known CHECK ("part" IN ('connector', 'installer')),
  CONSTRAINT cad_device_updates_outcome_known CHECK (
    "outcome" IN ('staged', 'started', 'installed', 'failed', 'rolled_back', 'withdrawn')
  ),
  CONSTRAINT cad_device_updates_reason_shape CHECK ("reason" ~ '^([a-z][a-z0-9_]{0,39})?$'),
  CONSTRAINT cad_device_updates_version_length CHECK (char_length("version") BETWEEN 1 AND 40)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_device_updates_newest" ON "cad_device_updates" ("device_id", "happened_at" DESC);
--> statement-breakpoint
SELECT secure_table('cad_device_updates', 'organization_id = current_org() AND user_id = current_user_id()');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION cad_office_device_updates(may_manage_people boolean) RETURNS TABLE (
  device_id uuid, updates_by text, version text, part text, outcome text, reason text, happened_at timestamp with time zone
)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.id, d.updates_by, u.version, u.part, u.outcome, NULLIF(u.reason, ''), u.happened_at
  FROM cad_devices d
  LEFT JOIN LATERAL (
    SELECT n.version, n.part, n.outcome, n.reason, n.happened_at
    FROM cad_device_updates n
    WHERE n.device_id = d.id AND n.organization_id = d.organization_id
    ORDER BY n.happened_at DESC, n.received_at DESC
    LIMIT 1
  ) u ON true
  WHERE may_manage_people AND d.organization_id = current_org() AND d.credential = 'token'
$$;
--> statement-breakpoint
COMMENT ON FUNCTION cad_office_device_updates(boolean) IS
  'For each connected computer of the current organization, what its IT set for updates and the newest update it told of, for a caller who may manage its people (ADR-0230). Reads past the cad_devices and cad_device_updates policies.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION cad_office_device_updates(boolean) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION cad_office_device_updates(boolean) TO %I', rls_role('rw'));
END $$;
