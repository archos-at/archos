-- 0285: document_copy_runs.target_scope / target_project_id: the shelf a copy
-- run copies INTO, which may be another shelf of the same organization than
-- the one its files come from (`scope`, `project_id`): another project, the
-- Bürobibliothek or the requester's own shelf. NULL on a run from before 0285:
-- it copied within its own shelf. A personal target is the requester's shelf.
ALTER TABLE "document_copy_runs" ADD COLUMN IF NOT EXISTS "target_scope" text;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" ADD COLUMN IF NOT EXISTS "target_project_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" DROP CONSTRAINT IF EXISTS document_copy_runs_target_project_fkey;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" ADD CONSTRAINT document_copy_runs_target_project_fkey
  FOREIGN KEY ("target_project_id", "organization_id")
  REFERENCES "projects" ("id", "organization_id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" DROP CONSTRAINT IF EXISTS document_copy_runs_target_scope_check;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" ADD CONSTRAINT document_copy_runs_target_scope_check
  CHECK ("target_scope" IS NULL OR "target_scope" IN ('project', 'office_shelf', 'personal'));
--> statement-breakpoint
ALTER TABLE "document_copy_runs" DROP CONSTRAINT IF EXISTS document_copy_runs_target_owner_check;
--> statement-breakpoint
ALTER TABLE "document_copy_runs" ADD CONSTRAINT document_copy_runs_target_owner_check
  CHECK (("target_project_id" IS NOT NULL) = ("target_scope" IS NOT DISTINCT FROM 'project'));
--> statement-breakpoint
COMMENT ON TABLE "document_copy_runs" IS
  'A copy of one or several files into a folder of the same or another shelf of the organization (target_scope, target_project_id; NULL: the same shelf) and its undo, worked by the BFF jobs copy_items and remove_copied_items. Ids, names and refusal codes only.';
