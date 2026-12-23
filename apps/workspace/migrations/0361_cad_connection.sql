-- 0361: a person's CAD program, connected to the workspace (ADR-0230).
--
-- ## Why
--
-- An office draws in CAD. The agent reads and changes the model a person has
-- open through a connector on that person's machine, which dials out; nothing
-- dials in. The database is the queue between the two, so no replica has to
-- hold the machine's connection and a call outlives a deploy.
--
-- ## The rows
--
-- `cad_devices`: one machine a person connected. It holds one credential at a
-- time, first the one-time code, then the token the code was exchanged for;
-- only a selector to find it by and a hash to check it. Disconnecting deletes
-- the row and everything under it.
-- `cad_instances`: the projects open in CAD on that machine, as the connector
-- last said. One is live while `last_seen_at` is under a minute old.
-- `cad_project_links`: which workspace project a CAD project is, remembered per
-- person, since the key comes from the file's place on that person's machine.
-- `cad_calls`: one question to one instance. Transient: whoever takes the answer
-- deletes the row. An exported model waits in `file_id` until it is checked or
-- filed; `work` then says how that went, for a request that stopped waiting, and
-- the row is swept with whatever file it still holds. A row outlives its machine
-- only for that: a file nobody could delete yet still has a row that names it.
-- A change settles in `cad_changes` as the answer arrives, waited for or not.
-- `cad_checks`: the last check of the model as it stands in CAD, before anyone
-- filed it. The person's own: an unfinished model is not the office's to judge.
-- `cad_changes`: a change previewed against the model, then what became of it.
-- Kept: it is the record of what the agent did in the office's model.
--
-- ## RLS
--
-- Everything is the person's own: a machine, and the model open on it, is never
-- another member's to read or to drive.

CREATE TABLE IF NOT EXISTS "cad_devices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "name" text,
  "platform" text,
  "connector_version" text,
  "credential" text NOT NULL,
  "credential_selector" text NOT NULL,
  "credential_hash" text NOT NULL,
  "code_expires_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "connected_at" timestamp with time zone,
  "last_seen_at" timestamp with time zone,
  "problem" text,
  CONSTRAINT cad_devices_credential_known CHECK ("credential" IN ('code', 'token')),
  CONSTRAINT cad_devices_code_expires CHECK (("credential" = 'code') = ("code_expires_at" IS NOT NULL)),
  CONSTRAINT cad_devices_token_connected CHECK (("credential" = 'token') = ("connected_at" IS NOT NULL)),
  CONSTRAINT cad_devices_selector_shape CHECK ("credential_selector" ~ '^[A-Za-z0-9_-]{22}$'),
  CONSTRAINT cad_devices_hash_shape CHECK ("credential_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_cad_devices_selector" ON "cad_devices" ("credential_selector");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_devices_person" ON "cad_devices" ("organization_id", "user_id", "created_at");
--> statement-breakpoint
SELECT secure_table('cad_devices', 'organization_id = current_org() AND user_id = current_user_id()');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION cad_device_owner(selector text) RETURNS TABLE (organization_id text, user_id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.organization_id, d.user_id FROM cad_devices d WHERE d.credential_selector = selector
$$;
--> statement-breakpoint
COMMENT ON FUNCTION cad_device_owner(text) IS
  'Whose device a credential with this selector is, or no row (ADR-0230). Reads past the cad_devices policy, and only those two columns.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION cad_device_owner(text) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION cad_device_owner(text) TO %I, %I', rls_role('rw'), rls_role('platform'));
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cad_instances" (
  "id" uuid NOT NULL,
  "device_id" uuid NOT NULL REFERENCES "cad_devices"("id") ON DELETE CASCADE,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "project_key" text NOT NULL,
  "project_name" text NOT NULL,
  "project_kind" text NOT NULL,
  "cad_version" text NOT NULL,
  "addon_version" text,
  "warning" text,
  "model_revision" text,
  "selection" jsonb,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("device_id", "id"),
  CONSTRAINT cad_instances_key_shape CHECK ("project_key" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT cad_instances_kind_known CHECK ("project_kind" IN ('solo', 'teamwork', 'untitled'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_instances_person" ON "cad_instances" ("organization_id", "user_id", "last_seen_at");
--> statement-breakpoint
SELECT secure_table('cad_instances', 'organization_id = current_org() AND user_id = current_user_id()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cad_project_links" (
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "project_key" text NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "linked_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("organization_id", "user_id", "project_key"),
  CONSTRAINT cad_project_links_key_shape CHECK ("project_key" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_project_links_project" ON "cad_project_links" ("project_id");
--> statement-breakpoint
SELECT secure_table('cad_project_links', 'organization_id = current_org() AND user_id = current_user_id()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cad_calls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "device_id" uuid REFERENCES "cad_devices"("id") ON DELETE SET NULL,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "instance_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "input" jsonb NOT NULL,
  "purpose" jsonb,
  "file_id" uuid,
  "file_bytes" bigint,
  "work" jsonb,
  "status" text DEFAULT 'queued' NOT NULL,
  "result" jsonb,
  "error" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "started_at" timestamp with time zone,
  "finished_at" timestamp with time zone,
  "deadline_at" timestamp with time zone NOT NULL,
  CONSTRAINT cad_calls_status_known CHECK ("status" IN ('queued', 'running', 'completed', 'failed')),
  CONSTRAINT cad_calls_started CHECK (("status" = 'queued') = ("started_at" IS NULL)),
  CONSTRAINT cad_calls_finished CHECK (("status" IN ('completed', 'failed')) = ("finished_at" IS NOT NULL)),
  CONSTRAINT cad_calls_answer CHECK (("status" = 'completed') = ("result" IS NOT NULL) AND ("status" = 'failed') = ("error" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_calls_queue" ON "cad_calls" ("device_id", "created_at") WHERE "status" = 'queued';
--> statement-breakpoint
SELECT secure_table('cad_calls', 'organization_id = current_org() AND user_id = current_user_id()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cad_changes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "project_key" text NOT NULL,
  "cad_project_name" text NOT NULL,
  "title" text NOT NULL,
  "input" jsonb NOT NULL,
  "basis" text NOT NULL,
  "changes" jsonb NOT NULL,
  "status" text DEFAULT 'previewed' NOT NULL,
  "outcome" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "decided_at" timestamp with time zone,
  "finished_at" timestamp with time zone,
  CONSTRAINT cad_changes_status_known CHECK ("status" IN ('previewed', 'applying', 'applied', 'refused', 'unknown')),
  CONSTRAINT cad_changes_decided CHECK (("status" = 'previewed') = ("decided_at" IS NULL)),
  CONSTRAINT cad_changes_finished CHECK (("status" IN ('previewed', 'applying')) = ("finished_at" IS NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_changes_project" ON "cad_changes" ("organization_id", "user_id", "project_id", "created_at");
--> statement-breakpoint
SELECT secure_table('cad_changes', 'organization_id = current_org() AND user_id = current_user_id()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cad_checks" (
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "project_key" text NOT NULL,
  "cad_project_name" text NOT NULL,
  "model_revision" text,
  "report" jsonb NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("organization_id", "user_id", "project_id", "project_key"),
  CONSTRAINT cad_checks_key_shape CHECK ("project_key" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_checks_project" ON "cad_checks" ("project_id");
--> statement-breakpoint
SELECT secure_table('cad_checks', 'organization_id = current_org() AND user_id = current_user_id()');
