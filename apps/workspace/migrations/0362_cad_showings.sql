-- 0362: what an answer showed in a person's CAD program.
--
-- An answer that highlighted elements can show them again, and end the
-- highlight, after its turn is over. `input` is the call as it was made: element
-- ids and colours, no model content. `showing` says it is the highlight the
-- program draws now, as far as the workspace asked for it; it counts only while
-- `instance_id` is still open. Rows go after 30 days, with the next one written.
-- No foreign key to the message: the row is written while its answer is.
CREATE TABLE IF NOT EXISTS "cad_showings" (
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "answer_id" uuid NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "instance_id" uuid NOT NULL,
  "input" jsonb NOT NULL,
  "elements" integer NOT NULL,
  "showing" boolean NOT NULL,
  "shown_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("organization_id", "user_id", "answer_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cad_showings_project" ON "cad_showings" ("project_id");
--> statement-breakpoint
SELECT secure_table('cad_showings', 'organization_id = current_org() AND user_id = current_user_id()');
