\set ON_ERROR_STOP on
-- Reverse 0283. ORDER: roll the frontend back first; the newer build bins
-- personal folders, writes deletion_queue.owner_user_id and runs bin_entry_runs.
--
-- Lossy: every run is forgotten. A personal folder still in the bin, and its
-- entry, are purged-for-good state the older schema cannot hold: the entries
-- are closed as restored and their folders brought back where they were, so
-- nothing a person binned is lost; a purged personal tombstone is removed.
DROP TABLE IF EXISTS "bin_entry_runs";
--> statement-breakpoint
UPDATE "deletion_queue" SET "status" = 'restored'
  WHERE "owner_user_id" IS NOT NULL AND "status" IN ('pending', 'failed');
--> statement-breakpoint
UPDATE "project_folders" SET "deleted_at" = NULL, "deleted_by" = NULL, "bin_root_id" = NULL
  WHERE "scope" = 'personal' AND "deleted_at" IS NOT NULL AND "purged_at" IS NULL;
--> statement-breakpoint
DELETE FROM "project_folders" WHERE "scope" = 'personal' AND "purged_at" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('deletion_queue', 'organization_id = current_org()');
--> statement-breakpoint
ALTER TABLE "deletion_queue" DROP COLUMN IF EXISTS "owner_user_id";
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

  SELECT shelf_bin_lock_key(f.scope, f.organization_id, f.project_id) INTO target_key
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
DROP FUNCTION IF EXISTS shelf_bin_lock_key(text, text, uuid, text);
--> statement-breakpoint
DROP INDEX IF EXISTS "project_folders_personal_bin_idx";
--> statement-breakpoint
ALTER TABLE "project_folders" DROP CONSTRAINT IF EXISTS "project_folders_bin_state_check";
--> statement-breakpoint
ALTER TABLE "project_folders"
  ADD CONSTRAINT "project_folders_bin_state_check" CHECK (
    ("purged_at" IS NULL OR "deleted_at" IS NOT NULL)
    AND ("bin_root_id" IS NULL OR "deleted_at" IS NOT NULL)
    AND ("deleted_at" IS NULL OR "scope" IN ('project', 'office_shelf'))
  );
