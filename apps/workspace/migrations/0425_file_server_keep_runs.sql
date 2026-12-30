-- 0425: file_server_keep_runs — a person's copy of many files of the office's server into a project.
--
-- The BFF job `keep_server_files` works it a slice at a time, so it goes on when the page is
-- closed. `files` is what became of the first `cursor` of the `items`. Paths, names and ids only.
CREATE TABLE IF NOT EXISTS "file_server_keep_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "requested_by" text NOT NULL,
  "status" text NOT NULL,
  "from_folder" text,
  "matches_folders" boolean NOT NULL,
  "folder_id" uuid,
  "same_name" text NOT NULL,
  "items" jsonb NOT NULL,
  "cursor" integer DEFAULT 0 NOT NULL,
  "files" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "problem" text,
  "away_since" timestamp with time zone,
  "job_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT file_server_keep_runs_project_fk
    FOREIGN KEY ("project_id", "organization_id")
    REFERENCES "projects" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT file_server_keep_runs_status_check
    CHECK ("status" IN ('copying', 'copied', 'stopped', 'failed')),
  CONSTRAINT file_server_keep_runs_same_name_check
    CHECK ("same_name" IN ('keep_both', 'replace', 'ask')),
  CONSTRAINT file_server_keep_runs_lists_bounded
    CHECK (jsonb_array_length("items") <= 5000 AND jsonb_array_length("files") = "cursor")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_server_keep_runs_requester"
  ON "file_server_keep_runs" ("project_id", "requested_by", "created_at" DESC);
--> statement-breakpoint
SELECT grid_secure_table('file_server_keep_runs', 'organization_id = grid_current_org()');
