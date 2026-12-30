-- 0421: an invitation to the office also says which projects it opens, and with which role.
--
-- A project role can only be given to somebody who is in the office, so the row waits
-- until the person has joined. It is deleted once the role is given, or can no longer be.
CREATE TABLE IF NOT EXISTS "invitation_projects" (
  "organization_id" text NOT NULL,
  "invitation_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "role_slug" text NOT NULL,
  "invited_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT invitation_projects_pk PRIMARY KEY ("organization_id", "invitation_id", "project_id"),
  CONSTRAINT invitation_projects_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT invitation_projects_role_known
    CHECK ("role_slug" IN ('project-viewer', 'project-contributor', 'project-editor', 'project-admin'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_invitation_projects_project" ON "invitation_projects" ("project_id", "organization_id");
--> statement-breakpoint
SELECT secure_table('invitation_projects', 'organization_id = current_org()');
