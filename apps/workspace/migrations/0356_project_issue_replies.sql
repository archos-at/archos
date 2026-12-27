-- 0356: replies on an issue handed over from an answer (0353, ADR-0228).
--
-- Whoever received such an issue could settle it but not answer: a question
-- back went to another channel. Deleting the issue deletes its replies.
--
-- Locks: the key takes SHARE ROW EXCLUSIVE on `project_issues` until the
-- commit, so writes there wait and reads do not. The new table is empty.
CREATE TABLE IF NOT EXISTS "project_issue_replies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "issue_id" uuid NOT NULL,
  "body" text NOT NULL,
  "created_by" text NOT NULL,
  "by_agent" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT project_issue_replies_issue_fk
    FOREIGN KEY ("issue_id") REFERENCES "project_issues"("id") ON DELETE CASCADE,
  CONSTRAINT project_issue_replies_body_length CHECK (char_length(btrim("body")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_issue_replies_issue" ON "project_issue_replies" ("issue_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_issue_replies_organization_id" ON "project_issue_replies" ("organization_id");
--> statement-breakpoint
SELECT secure_table('project_issue_replies', 'organization_id = current_org()');
