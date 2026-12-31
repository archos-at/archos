-- 0417: the office's own file server, connected to the workspace.
--
-- A program on the office's server dials out; nothing dials in. The database is the queue
-- between the two, so no replica has to hold the program's connection.
--
-- * `file_server_codes`: a code an admin makes, good once and for an hour. Only its hash.
-- * `file_servers`: one server of the OFFICE, not of a person. The program holds the token,
--   this row a selector to find it by and a hash to check it. A program that signed off has
--   neither; its row and its links wait for the same machine to come back. `machine_id` is
--   the id the program made for itself, and the only thing a server is recognised by.
-- * `file_server_links`: a folder of the server that belongs to a project. Only a linked
--   folder can be looked at, by whoever may see the project. `name` is what it is called
--   under `/server/`, and stays when another folder of the same name is unlinked.
-- * `file_server_calls`: one question to one server. Transient: whoever asked takes the
--   answer and the row goes. The answer, up to 8 MB, lies in `file_server_answers`, so
--   the queue never reads it. The `file_…` columns are the one file that travels with it:
--   of `send` a staged upload (`upload_link_stagings` forgets the bytes), of `save` a file
--   of the workspace the server fetches.
-- * `file_server_kept_files`: where a document filed from a server came from, one row for
--   each version that was. It outlives the server.
-- * `file_server_keeps`: who is filing a path of the server into a project right now, so
--   two people make one document of it.
--
-- `document_access_log` also takes a file of a server: who opened or downloaded which one,
-- through which project. Such a row names the server and the path in place of a document.
--
-- Locks, held until the transaction of all pending migrations commits: `projects` and
-- `documents` can be read but not written (their new foreign keys), and nobody reads or
-- writes `document_access_log`, whose rows are read once to check them. So that comes last,
-- and a lock that is not free within five seconds fails the migration, which then runs again.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "file_server_codes" (
  "code_hash" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  CONSTRAINT file_server_codes_hash_shape CHECK ("code_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_server_codes_person" ON "file_server_codes" ("organization_id", "created_by");
--> statement-breakpoint
SELECT secure_table('file_server_codes', 'organization_id = current_org()');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION file_server_code_organization(hash text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.organization_id FROM file_server_codes c WHERE c.code_hash = hash
$$;
--> statement-breakpoint
COMMENT ON FUNCTION file_server_code_organization(text) IS
  'Whose code has this hash, or null. Reads past the file_server_codes policy, and only that column.';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "file_servers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "machine_id" uuid NOT NULL,
  "name" text NOT NULL,
  "platform" text NOT NULL,
  "version" text NOT NULL,
  "credential_selector" text,
  "credential_hash" text,
  "folders" jsonb NOT NULL,
  "reading" jsonb,
  "connected_by" text NOT NULL,
  "connected_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT file_servers_id_organization UNIQUE ("id", "organization_id"),
  CONSTRAINT file_servers_machine UNIQUE ("organization_id", "machine_id"),
  CONSTRAINT file_servers_platform_known CHECK ("platform" IN ('windows', 'macos', 'linux')),
  CONSTRAINT file_servers_name_bounded CHECK (char_length("name") BETWEEN 1 AND 200),
  CONSTRAINT file_servers_credential_whole CHECK (("credential_selector" IS NULL) = ("credential_hash" IS NULL)),
  CONSTRAINT file_servers_selector_shape CHECK ("credential_selector" ~ '^[A-Za-z0-9_-]{22}$'),
  CONSTRAINT file_servers_hash_shape CHECK ("credential_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_file_servers_selector" ON "file_servers" ("credential_selector");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_servers_organization" ON "file_servers" ("organization_id", "name");
--> statement-breakpoint
SELECT secure_table('file_servers', 'organization_id = current_org()');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION file_server_organization(selector text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.organization_id FROM file_servers s WHERE s.credential_selector = selector
$$;
--> statement-breakpoint
COMMENT ON FUNCTION file_server_organization(text) IS
  'Whose server a token with this selector is, or null. Reads past the file_servers policy, and only that column.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION file_server_code_organization(text), file_server_organization(text) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION file_server_code_organization(text), file_server_organization(text) TO %I, %I', rls_role('rw'), rls_role('platform'));
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "file_server_links" (
  "project_id" uuid NOT NULL,
  "server_id" uuid NOT NULL,
  "folder" text NOT NULL,
  "name" text NOT NULL,
  "organization_id" text NOT NULL,
  "linked_by" text NOT NULL,
  "linked_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("project_id", "server_id", "folder"),
  CONSTRAINT file_server_links_name UNIQUE ("project_id", "name"),
  CONSTRAINT file_server_links_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT file_server_links_server_fk
    FOREIGN KEY ("server_id", "organization_id") REFERENCES "file_servers"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT file_server_links_folder_bounded CHECK (octet_length("folder") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_server_links_server" ON "file_server_links" ("server_id");
--> statement-breakpoint
SELECT secure_table('file_server_links', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "file_server_calls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "server_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "asked_by" text NOT NULL,
  "question_id" uuid NOT NULL,
  "tool" text NOT NULL,
  "arguments" jsonb NOT NULL,
  "file_id" uuid,
  "file_size" bigint,
  "file_sha256" text,
  "file_refused" text,
  "status" text DEFAULT 'queued' NOT NULL,
  "error" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "started_at" timestamp with time zone,
  "given_again" boolean DEFAULT false NOT NULL,
  "finished_at" timestamp with time zone,
  "deadline_at" timestamp with time zone NOT NULL,
  CONSTRAINT file_server_calls_id_organization UNIQUE ("id", "organization_id"),
  CONSTRAINT file_server_calls_server_fk
    FOREIGN KEY ("server_id", "organization_id") REFERENCES "file_servers"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT file_server_calls_tool_known CHECK ("tool" IN ('list', 'glob', 'grep', 'read', 'send', 'save')),
  CONSTRAINT file_server_calls_status_known CHECK ("status" IN ('queued', 'running', 'completed', 'failed')),
  CONSTRAINT file_server_calls_started CHECK (("status" = 'queued') = ("started_at" IS NULL)),
  CONSTRAINT file_server_calls_finished CHECK (("status" IN ('completed', 'failed')) = ("finished_at" IS NOT NULL)),
  CONSTRAINT file_server_calls_error CHECK (("status" = 'failed') = ("error" IS NOT NULL)),
  CONSTRAINT file_server_calls_file CHECK ("tool" IN ('send', 'save') OR ("file_id" IS NULL AND "file_refused" IS NULL)),
  CONSTRAINT file_server_calls_save_brings_file CHECK ("tool" <> 'save' OR ("file_id" IS NOT NULL AND "file_size" IS NOT NULL)),
  CONSTRAINT file_server_calls_refused_known CHECK ("file_refused" IN ('too_large', 'quota'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_server_calls_queue" ON "file_server_calls" ("server_id", "created_at") WHERE "status" = 'queued';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_server_calls_server" ON "file_server_calls" ("server_id", "status");
--> statement-breakpoint
SELECT secure_table('file_server_calls', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "file_server_answers" (
  "call_id" uuid PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "content" text NOT NULL,
  CONSTRAINT file_server_answers_call_fk
    FOREIGN KEY ("call_id", "organization_id") REFERENCES "file_server_calls"("id", "organization_id") ON DELETE CASCADE
);
--> statement-breakpoint
SELECT secure_table('file_server_answers', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "file_server_kept_files" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid,
  "server_id" uuid,
  "server_name" text NOT NULL,
  "path" text NOT NULL,
  "path_key" text NOT NULL,
  "size" bigint NOT NULL,
  "modified_at" timestamp with time zone NOT NULL,
  "sha256" text NOT NULL,
  "kept_by" text NOT NULL,
  "kept_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT file_server_kept_files_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT file_server_kept_files_server_fk
    FOREIGN KEY ("server_id", "organization_id") REFERENCES "file_servers"("id", "organization_id") ON DELETE SET NULL ("server_id"),
  CONSTRAINT file_server_kept_files_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT file_server_kept_files_path_key_shape CHECK ("path_key" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT file_server_kept_files_sha256_shape CHECK ("sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_server_kept_files_path" ON "file_server_kept_files" ("project_id", "path_key", "kept_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_server_kept_files_document" ON "file_server_kept_files" ("document_id", "kept_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_server_kept_files_server" ON "file_server_kept_files" ("server_id");
--> statement-breakpoint
SELECT secure_table('file_server_kept_files', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "file_server_keeps" (
  "project_id" uuid NOT NULL,
  "path_key" text NOT NULL,
  "organization_id" text NOT NULL,
  "holder" uuid NOT NULL,
  "held_until" timestamp with time zone NOT NULL,
  PRIMARY KEY ("project_id", "path_key"),
  CONSTRAINT file_server_keeps_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT file_server_keeps_path_key_shape CHECK ("path_key" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
SELECT secure_table('file_server_keeps', 'organization_id = current_org()');
--> statement-breakpoint
ALTER TABLE "document_access_log"
  ALTER COLUMN "document_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "server_name" text,
  ADD COLUMN IF NOT EXISTS "server_path" text;
--> statement-breakpoint
COMMENT ON COLUMN "document_access_log"."server_path" IS
  'A file on the office''s own server in place of a document: the shared folder''s name, then the way below it. server_name is what the server was called then.';
--> statement-breakpoint
ALTER TABLE "document_access_log"
  DROP CONSTRAINT IF EXISTS "document_access_log_open_needs_own_list",
  DROP CONSTRAINT IF EXISTS "document_access_log_document_or_server";
--> statement-breakpoint
ALTER TABLE "document_access_log"
  ADD CONSTRAINT "document_access_log_open_needs_own_list"
    CHECK ("kind" = 'download' OR "own_list" OR "server_path" IS NOT NULL),
  ADD CONSTRAINT "document_access_log_document_or_server"
    CHECK (("document_id" IS NULL) = ("server_path" IS NOT NULL) AND ("server_name" IS NULL) = ("server_path" IS NULL) AND ("server_path" IS NULL OR "scope" = 'project'));
