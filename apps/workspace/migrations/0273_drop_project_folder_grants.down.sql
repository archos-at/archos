-- Reverse 0273: the table again, empty. Its rows were the role lists 0128
-- already carried into WorkOS; nothing reads them back.
CREATE TABLE IF NOT EXISTS "project_folder_grants" (
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "folder_id" uuid NOT NULL,
  "role_slug" text NOT NULL,
  "level" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "project_folder_grants_pk" PRIMARY KEY ("folder_id", "role_slug"),
  CONSTRAINT "project_folder_grants_level_check" CHECK ("level" IN ('read', 'write')),
  -- A WorkOS slug (no whitespace, at most 100 characters), or `*` for every
  -- member of the project. A slug may not start with `*`, so the two never meet.
  CONSTRAINT "project_folder_grants_role_check" CHECK (
    "role_slug" = '*' OR "role_slug" ~ '^[^*[:space:]][^[:space:]]{0,99}$'
  ),
  -- The folder's own project, so a grant cannot point across projects; and the
  -- project's organization, so the column the policy trusts is structural
  -- (`projects_id_organization_id_key`, migration 0067).
  CONSTRAINT "project_folder_grants_folder_fkey" FOREIGN KEY ("folder_id", "project_id")
    REFERENCES "project_folders"("id", "project_id") ON DELETE CASCADE,
  CONSTRAINT "project_folder_grants_project_fkey" FOREIGN KEY ("project_id", "organization_id")
    REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE
);
--> statement-breakpoint
COMMENT ON TABLE "project_folder_grants" IS
  'One role''s access to a folder with its own access list (ADR-0088): read, or write. `*` is every project member. Effective access is the minimum over the folder and its ancestors with own lists; the project permission caps write.';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_folder_grants_project_idx" ON "project_folder_grants" ("project_id");
--> statement-breakpoint
SELECT grid_secure_table('project_folder_grants', 'organization_id = grid_current_org()');
