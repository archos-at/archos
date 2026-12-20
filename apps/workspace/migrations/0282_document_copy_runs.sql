-- 0282: document_copy_runs — a person's copy of one or several files into a
-- folder of the same shelf, and the undo that deletes the copies again.
--
-- The BFF jobs `copy_items` and `remove_copied_items`
-- (`bff/projects/document-copy-runs/job.ts`) work the run a bounded slice at a
-- time: each file is read from object storage and stored again as a new
-- document through the shelf's upload, so it has its own row, its own object
-- and its own ingest. `status` walks copying -> copied (-> copying again once
-- conflicts are answered, or -> removing -> removed); failed ends a run whose
-- job stalled. Ids, names and refusal codes only, never document content.
CREATE TABLE IF NOT EXISTS "document_copy_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "scope" text NOT NULL,
  "project_id" uuid,
  "requested_by" text NOT NULL,
  "status" text NOT NULL,
  "target_folder_id" uuid,
  "items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "cursor" integer DEFAULT 0 NOT NULL,
  "copied" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "refusals" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "conflicts" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "skipped_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "remove_cursor" integer DEFAULT 0 NOT NULL,
  "removed" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "remove_failures" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "job_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT document_copy_runs_project_fkey
    FOREIGN KEY ("project_id", "organization_id")
    REFERENCES "projects" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT document_copy_runs_scope_check
    CHECK ("scope" IN ('project', 'office_shelf', 'personal')),
  CONSTRAINT document_copy_runs_scope_owner_check
    CHECK (("scope" = 'project') = ("project_id" IS NOT NULL)),
  CONSTRAINT document_copy_runs_status_check
    CHECK ("status" IN ('copying', 'copied', 'removing', 'removed', 'failed')),
  CONSTRAINT document_copy_runs_lists_bounded
    CHECK (
      jsonb_array_length("items") <= 2000
      AND jsonb_array_length("copied") <= 2000
      AND jsonb_array_length("refusals") <= 2000
      AND jsonb_array_length("conflicts") <= 1000
      AND jsonb_array_length("skipped_ids") <= 1000
      AND jsonb_array_length("removed") <= 2000
      AND jsonb_array_length("remove_failures") <= 2000
    )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_copy_runs_requester_recent_idx"
  ON "document_copy_runs" ("organization_id", "requested_by", "created_at" DESC);
--> statement-breakpoint
COMMENT ON TABLE "document_copy_runs" IS
  'A copy of one or several files into a folder of the same shelf and its undo, worked by the BFF jobs copy_items and remove_copied_items. Ids, names and refusal codes only.';
--> statement-breakpoint
SELECT grid_secure_table('document_copy_runs', 'organization_id = grid_current_org()');
