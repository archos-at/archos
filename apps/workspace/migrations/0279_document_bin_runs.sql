-- 0279: document_bin_runs — a person's delete of several selected files at once
-- (ADR-0121): to the shelf's Papierkorb on a project or the Bürobibliothek, for
-- good on Meine Ablage, and the undo that brings the binned ones back.
--
-- The BFF jobs `bin_documents` and `restore_binned_documents`
-- (`lib/projects/document-bin-runs/job.ts`) work the run a bounded slice at a time and
-- record each file's outcome here; the browser only starts the run, reads this
-- row and asks for the undo. `status` walks binning -> binned (-> restoring ->
-- restored); failed ends a run whose job stalled. Ids and refusal codes only,
-- never document content; the lists are bounded by the CHECK.
CREATE TABLE IF NOT EXISTS "document_bin_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "scope" text NOT NULL,
  "project_id" uuid,
  "requested_by" text NOT NULL,
  "status" text NOT NULL,
  "document_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "cursor" integer DEFAULT 0 NOT NULL,
  "binned_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "refusals" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "restored_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "restore_failures" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "purge_after" timestamp with time zone,
  "job_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT document_bin_runs_project_fkey
    FOREIGN KEY ("project_id", "organization_id")
    REFERENCES "projects" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT document_bin_runs_scope_check
    CHECK ("scope" IN ('project', 'office_shelf', 'personal')),
  CONSTRAINT document_bin_runs_scope_owner_check
    CHECK (("scope" = 'project') = ("project_id" IS NOT NULL)),
  CONSTRAINT document_bin_runs_status_check
    CHECK ("status" IN ('binning', 'binned', 'restoring', 'restored', 'failed')),
  CONSTRAINT document_bin_runs_lists_bounded
    CHECK (
      jsonb_array_length("document_ids") <= 1000
      AND jsonb_array_length("binned_ids") <= 1000
      AND jsonb_array_length("refusals") <= 1000
      AND jsonb_array_length("restored_ids") <= 1000
      AND jsonb_array_length("restore_failures") <= 1000
    )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_bin_runs_requester_recent_idx"
  ON "document_bin_runs" ("organization_id", "requested_by", "created_at" DESC);
--> statement-breakpoint
COMMENT ON TABLE "document_bin_runs" IS
  'A delete of several selected files and its undo (ADR-0121), worked by the BFF jobs bin_documents and restore_binned_documents. Ids and refusal codes only.';
--> statement-breakpoint
SELECT grid_secure_table('document_bin_runs', 'organization_id = grid_current_org()');
