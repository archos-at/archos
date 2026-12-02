-- 0282: Meine Ablage gets a Papierkorb, and every bin restores or empties many
-- entries at once (ADR-0193, ADR-0195).
--
-- ## A person's own bin
--
-- A personal folder (scope `personal`, 0263) now goes to the bin as a project
-- or office shelf folder does (0115, 0264): the subtree gets `deleted_at` and
-- `bin_root_id`, a `deletion_queue` row is the entry, the purge leaves a
-- tombstone. A single file goes the same way, in a holder folder of its own.
--
-- Only the owner reads it. The folders and documents already carry their owner
-- (0263). The entry carries the folder's path in `display_name`, so
-- `deletion_queue` learns `owner_user_id` and the owner-only clause of 0263:
-- a colleague or an administrator matches no one else's personal entry. The
-- purger reads in the platform scope, the BFF's purge as the system reader
-- `bin-purge` (`bff/db/tenant-context.ts`).
--
-- The bin lock of a personal shelf is keyed by its organization and owner:
-- `shelf_bin_lock_key` gains the owner as a fourth argument, and the trigger
-- that refuses filing into a deleted folder (0264) takes that lock for a
-- personal folder too. The three-argument function stays for the previous
-- release, which never bins a personal folder.
--
-- ## Restoring and emptying many entries
--
-- `bin_entry_runs` is one person's restore of several selected entries, or the
-- emptying of a bin, worked by the BFF jobs `restore_bin_entries` and
-- `purge_bin_entries` (`bff/projects/bin-entry-runs/job.ts`). Ids and refusal
-- codes only; a run on a personal shelf is read by its requester alone.
ALTER TABLE "project_folders" DROP CONSTRAINT IF EXISTS "project_folders_bin_state_check";
--> statement-breakpoint
ALTER TABLE "project_folders"
  ADD CONSTRAINT "project_folders_bin_state_check" CHECK (
    ("purged_at" IS NULL OR "deleted_at" IS NOT NULL)
    AND ("bin_root_id" IS NULL OR "deleted_at" IS NOT NULL)
    AND ("deleted_at" IS NULL OR "scope" IN ('project', 'office_shelf', 'personal'))
  );
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_folders_personal_bin_idx"
  ON "project_folders" USING btree ("organization_id", "owner_user_id")
  WHERE "scope" = 'personal' AND "deleted_at" IS NOT NULL AND "purged_at" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION shelf_bin_lock_key(p_scope text, p_organization_id text, p_project_id uuid, p_owner_user_id text)
  RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_scope
    WHEN 'personal' THEN hashtextextended('personal-shelf-bin:' || p_organization_id || ':' || p_owner_user_id, 0)
    ELSE shelf_bin_lock_key(p_scope, p_organization_id, p_project_id)
  END
$$;
--> statement-breakpoint
COMMENT ON FUNCTION shelf_bin_lock_key(text, text, uuid, text) IS
  'The advisory lock of a shelf''s Papierkorb: a project''s by the project, the office shelf''s by its organization, a personal shelf''s by its organization and owner. The services (bff/projects/folder-bin-repository.ts) and the deleted-folder trigger take it through this one function.';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION refuse_write_into_deleted_folder() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  target uuid;
  target_key bigint;
  target_deleted timestamptz;
BEGIN
  IF TG_TABLE_NAME = 'documents' THEN
    target := NEW.folder_id;
    IF TG_OP = 'UPDATE' AND target IS NOT DISTINCT FROM OLD.folder_id THEN
      RETURN NEW;
    END IF;
  ELSE
    target := NEW.parent_id;
    IF TG_OP = 'UPDATE' AND target IS NOT DISTINCT FROM OLD.parent_id THEN
      RETURN NEW;
    END IF;
  END IF;
  IF target IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT shelf_bin_lock_key(f.scope, f.organization_id, f.project_id, f.owner_user_id) INTO target_key
    FROM project_folders f WHERE f.id = target;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF target_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock_shared(target_key);
  END IF;
  SELECT f.deleted_at INTO target_deleted FROM project_folders f WHERE f.id = target;
  IF target_deleted IS NOT NULL THEN
    RAISE EXCEPTION 'folder % is deleted; nothing may be filed into it', target
      USING ERRCODE = 'GFD01';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
ALTER TABLE "deletion_queue" ADD COLUMN IF NOT EXISTS "owner_user_id" text;
--> statement-breakpoint
COMMENT ON COLUMN "deletion_queue"."owner_user_id" IS
  'The owner of the personal shelf a bin entry lies on (0282); only that person, a system reader or the platform reads the row. NULL for every other entry.';
--> statement-breakpoint
SELECT secure_table('deletion_queue',
  'organization_id = current_org() AND (owner_user_id IS NULL OR owner_user_id = current_user_id() OR current_system_reader() IS NOT NULL)');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "bin_entry_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "scope" text NOT NULL,
  "project_id" uuid,
  "requested_by" text NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL,
  "entry_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "cursor" integer DEFAULT 0 NOT NULL,
  "done_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "refusals" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "job_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT bin_entry_runs_project_fkey
    FOREIGN KEY ("project_id", "organization_id")
    REFERENCES "projects" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT bin_entry_runs_scope_check
    CHECK ("scope" IN ('project', 'office_shelf', 'personal')),
  CONSTRAINT bin_entry_runs_scope_owner_check
    CHECK (("scope" = 'project') = ("project_id" IS NOT NULL)),
  CONSTRAINT bin_entry_runs_kind_check
    CHECK ("kind" IN ('restore', 'purge')),
  CONSTRAINT bin_entry_runs_status_check
    CHECK ("status" IN ('running', 'done', 'failed')),
  CONSTRAINT bin_entry_runs_lists_bounded
    CHECK (
      jsonb_array_length("entry_ids") <= 1000
      AND jsonb_array_length("done_ids") <= 1000
      AND jsonb_array_length("refusals") <= 1000
    )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bin_entry_runs_requester_recent_idx"
  ON "bin_entry_runs" ("organization_id", "requested_by", "created_at" DESC);
--> statement-breakpoint
COMMENT ON TABLE "bin_entry_runs" IS
  'A restore of several selected bin entries, or the emptying of a bin, worked by the BFF jobs restore_bin_entries and purge_bin_entries. Ids and refusal codes only.';
--> statement-breakpoint
SELECT secure_table('bin_entry_runs',
  'organization_id = current_org() AND (scope <> ''personal'' OR requested_by = current_user_id() OR current_system_reader() IS NOT NULL)');
