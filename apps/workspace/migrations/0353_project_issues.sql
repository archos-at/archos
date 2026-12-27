-- 0353: an issue that stands on no page of a document (ADR-0228).
--
-- An answer in a project's chat could become an issue only where it named a
-- place on a document (0321). `project_issues` holds the ones that name none,
-- each with a copy of the one answer it was handed over from. A copy, because
-- the chat may be private: 0322 hides its messages from the colleague, and
-- they stay hidden. Deleting the chat leaves the issue and its copy without
-- the link back; deleting the project deletes both.
--
-- Locks: the three keys take SHARE ROW EXCLUSIVE on `projects`,
-- `conversations` and `messages` until the commit, so writes there wait and
-- reads do not. The new table is empty, so nothing is scanned.
CREATE TABLE IF NOT EXISTS "project_issues" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "number" integer NOT NULL,
  "body" text NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "assignee_user_id" text,
  "due_on" date,
  "conversation_id" text,
  "answer_message_id" uuid,
  "answer" jsonb,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "closed_by" text,
  "closed_at" timestamp with time zone,
  CONSTRAINT project_issues_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_issues_conversation_fk
    FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL,
  CONSTRAINT project_issues_answer_message_fk
    FOREIGN KEY ("answer_message_id") REFERENCES "messages"("id") ON DELETE SET NULL,
  CONSTRAINT project_issues_number_positive CHECK ("number" >= 1),
  CONSTRAINT project_issues_status_known CHECK ("status" IN ('open', 'resolved', 'dismissed')),
  CONSTRAINT project_issues_body_length CHECK (char_length(btrim("body")) BETWEEN 1 AND 2000),
  CONSTRAINT project_issues_answer_shape CHECK ("answer" IS NULL OR jsonb_typeof("answer") = 'object'),
  CONSTRAINT project_issues_closing_complete
    CHECK (("status" = 'open') = ("closed_by" IS NULL) AND ("closed_by" IS NULL) = ("closed_at" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_project_issues_number" ON "project_issues" ("project_id", "number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_issues_list" ON "project_issues" ("organization_id", "project_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_issues_conversation" ON "project_issues" ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_issues_answer_message" ON "project_issues" ("answer_message_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_issues_due" ON "project_issues" ("due_on")
  WHERE "status" = 'open' AND "assignee_user_id" IS NOT NULL AND "due_on" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('project_issues', 'organization_id = current_org()');
