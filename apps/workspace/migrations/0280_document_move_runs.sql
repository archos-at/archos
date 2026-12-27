-- 0280: document_move_runs — a person's move of several selected files and
-- folders at once (ADR-0121), and the undo that moves them back.
--
-- The BFF jobs `move_items` and `return_moved_items`
-- (`lib/projects/document-move-runs/job.ts`) work the run a bounded slice at a time,
-- each folder through the single folder move and each file through the single
-- document move, and record each outcome here; the browser starts the run, reads
-- this row, answers the name conflicts it lists and asks for the undo. `status`
-- walks moving -> moved (-> moving again once conflicts are answered, or ->
-- returning -> returned); failed ends a run whose job stalled. Ids, names and
-- refusal codes only, never document content; the lists are bounded by the CHECK.
CREATE TABLE IF NOT EXISTS "document_move_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "scope" text NOT NULL,
  "project_id" uuid,
  "requested_by" text NOT NULL,
  "status" text NOT NULL,
  "target_folder_id" uuid,
  "items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "cursor" integer DEFAULT 0 NOT NULL,
  "moved" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "refusals" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "conflicts" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "skipped_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "return_cursor" integer DEFAULT 0 NOT NULL,
  "returned" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "return_failures" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "job_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT document_move_runs_project_fkey
    FOREIGN KEY ("project_id", "organization_id")
    REFERENCES "projects" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT document_move_runs_scope_check
    CHECK ("scope" IN ('project', 'office_shelf', 'personal')),
  CONSTRAINT document_move_runs_scope_owner_check
    CHECK (("scope" = 'project') = ("project_id" IS NOT NULL)),
  CONSTRAINT document_move_runs_status_check
    CHECK ("status" IN ('moving', 'moved', 'returning', 'returned', 'failed')),
  CONSTRAINT document_move_runs_lists_bounded
    CHECK (
      jsonb_array_length("items") <= 2000
      AND jsonb_array_length("moved") <= 2000
      AND jsonb_array_length("refusals") <= 2000
      AND jsonb_array_length("conflicts") <= 1000
      AND jsonb_array_length("skipped_ids") <= 1000
      AND jsonb_array_length("returned") <= 2000
      AND jsonb_array_length("return_failures") <= 2000
    )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_move_runs_requester_recent_idx"
  ON "document_move_runs" ("organization_id", "requested_by", "created_at" DESC);
--> statement-breakpoint
COMMENT ON TABLE "document_move_runs" IS
  'A move of several selected files and folders and its undo (ADR-0121), worked by the BFF jobs move_items and return_moved_items. Ids, names and refusal codes only.';
--> statement-breakpoint
SELECT grid_secure_table('document_move_runs', 'organization_id = grid_current_org()');
