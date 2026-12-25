-- 0374: what a project decided, as a record of its own (ADR-0234).
--
-- A decision lived in `project_memory`, which merges and rewords notes, or in
-- the record of a review meeting, which goes with its document. Neither can
-- show months later who decided what.
--
-- `project_decisions` holds one sentence per decision. That one was replaced
-- is not stored: it follows from a confirmed decision in
-- `project_decision_replacements` that names no part. The history in
-- `project_decision_events` and the sources are only added to, and a decision is
-- never deleted alone: the runtime role has no right to.
--
-- Locks: the keys take SHARE ROW EXCLUSIVE on `projects` and `documents` until
-- the commit, so writes there wait and reads do not. All tables are empty.
CREATE TABLE IF NOT EXISTS "project_decisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "number" integer NOT NULL,
  "statement" text NOT NULL,
  "question" text,
  "team_statement" text,
  "topic" text,
  "applies_to" text,
  "status" text NOT NULL,
  "decided_by_user_id" text,
  "decided_by_name" text,
  "decided_on" date,
  "basis" text,
  "reason" text,
  "asked_user_id" text,
  "reminded_at" timestamp with time zone,
  "confirmed_by" text,
  "confirmed_at" timestamp with time zone,
  "confirmed_revision" integer,
  "internal" boolean DEFAULT false NOT NULL,
  "restricted_folder_ids" uuid[],
  "revision" integer DEFAULT 1 NOT NULL,
  "created_by" text NOT NULL,
  "by_agent" boolean NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT project_decisions_tenant_key UNIQUE ("id", "project_id", "organization_id"),
  CONSTRAINT project_decisions_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_decisions_status_known CHECK ("status" IN ('open', 'unconfirmed', 'confirmed', 'not_decided')),
  CONSTRAINT project_decisions_basis_known CHECK ("basis" IS NULL OR "basis" IN ('in_writing', 'by_word')),
  CONSTRAINT project_decisions_confirmed_by_a_person
    CHECK (("status" = 'confirmed') = ("confirmed_by" IS NOT NULL) AND ("confirmed_by" IS NULL) = ("confirmed_at" IS NULL) AND ("confirmed_by" IS NULL) = ("confirmed_revision" IS NULL)),
  CONSTRAINT project_decisions_one_person_asked CHECK ("status" <> 'unconfirmed' OR "asked_user_id" IS NOT NULL),
  CONSTRAINT project_decisions_one_decider CHECK ("decided_by_user_id" IS NULL OR "decided_by_name" IS NULL),
  CONSTRAINT project_decisions_folders_mean_internal CHECK ("restricted_folder_ids" IS NULL OR ("internal" AND cardinality("restricted_folder_ids") > 0)),
  CONSTRAINT project_decisions_statement_length CHECK (char_length(btrim("statement")) BETWEEN 1 AND 1000),
  CONSTRAINT project_decisions_team_statement_length
    CHECK ("team_statement" IS NULL OR char_length(btrim("team_statement")) BETWEEN 1 AND 1000),
  CONSTRAINT project_decisions_reason_length CHECK (char_length("reason") <= 2000),
  CONSTRAINT project_decisions_decider_length CHECK (char_length("decided_by_name") <= 120),
  CONSTRAINT project_decisions_applies_to_length CHECK ("applies_to" IS NULL OR char_length(btrim("applies_to")) BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_project_decisions_number" ON "project_decisions" ("project_id", "number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decisions_list" ON "project_decisions" ("organization_id", "project_id", "status");
--> statement-breakpoint
SELECT secure_table('project_decisions', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_decision_replacements" (
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "decision_id" uuid NOT NULL,
  "replaces_id" uuid NOT NULL,
  "only_for" text,
  CONSTRAINT project_decision_replacements_pkey PRIMARY KEY ("decision_id", "replaces_id"),
  CONSTRAINT project_decision_replacements_decision_fk
    FOREIGN KEY ("decision_id", "project_id", "organization_id")
    REFERENCES "project_decisions"("id", "project_id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_decision_replacements_replaces_fk
    FOREIGN KEY ("replaces_id", "project_id", "organization_id")
    REFERENCES "project_decisions"("id", "project_id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_decision_replacements_not_itself CHECK ("decision_id" <> "replaces_id"),
  CONSTRAINT project_decision_replacements_part_length
    CHECK ("only_for" IS NULL OR char_length(btrim("only_for")) BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_replacements_replaces" ON "project_decision_replacements" ("replaces_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_replacements_organization_id" ON "project_decision_replacements" ("organization_id");
--> statement-breakpoint
SELECT secure_table('project_decision_replacements', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_decision_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "decision_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "act" text NOT NULL,
  "actor_user_id" text NOT NULL,
  "decision_source" text NOT NULL,
  "before" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT project_decision_events_decision_fk
    FOREIGN KEY ("decision_id") REFERENCES "project_decisions"("id") ON DELETE CASCADE,
  CONSTRAINT project_decision_events_act_known
    CHECK ("act" IN ('recorded', 'corrected', 'decided', 'confirmed', 'passed_on', 'denied', 'replaces_set', 'attachments_set')),
  CONSTRAINT project_decision_events_source_known CHECK ("decision_source" IN ('app', 'elicitation', 'agent')),
  CONSTRAINT project_decision_events_agent_never_answers
    CHECK (NOT ("decision_source" = 'agent' AND "act" IN ('confirmed', 'passed_on', 'denied')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_project_decision_events_revision" ON "project_decision_events" ("decision_id", "revision");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_events_organization_id" ON "project_decision_events" ("organization_id");
--> statement-breakpoint
SELECT secure_table('project_decision_events', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_decision_sources" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "decision_id" uuid NOT NULL,
  "label" text,
  "quote" text,
  "document_id" uuid,
  "document_name" text,
  "document_kind" text,
  "content_hash" text,
  "open_to_project" boolean DEFAULT false NOT NULL,
  "added_by" text NOT NULL,
  "added_revision" integer NOT NULL,
  "removed_revision" integer,
  "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  CONSTRAINT project_decision_sources_added_fk
    FOREIGN KEY ("decision_id", "added_revision") REFERENCES "project_decision_events"("decision_id", "revision") ON DELETE CASCADE,
  CONSTRAINT project_decision_sources_removed_fk
    FOREIGN KEY ("decision_id", "removed_revision") REFERENCES "project_decision_events"("decision_id", "revision") ON DELETE CASCADE,
  CONSTRAINT project_decision_sources_removed_later CHECK ("removed_revision" > "added_revision"),
  CONSTRAINT project_decision_sources_document_kind
    CHECK (("document_name" IS NULL) = ("document_kind" IS NULL) AND "document_kind" IN ('file', 'page')),
  CONSTRAINT project_decision_sources_document_fk
    FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE SET NULL,
  CONSTRAINT project_decision_sources_says_something
    CHECK ("label" IS NOT NULL OR "quote" IS NOT NULL OR "document_name" IS NOT NULL),
  CONSTRAINT project_decision_sources_label_length CHECK (char_length("label") <= 300),
  CONSTRAINT project_decision_sources_quote_length CHECK (char_length("quote") <= 1000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_sources_decision" ON "project_decision_sources" ("decision_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_sources_document" ON "project_decision_sources" ("document_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_sources_organization_id" ON "project_decision_sources" ("organization_id");
--> statement-breakpoint
SELECT secure_table('project_decision_sources', 'organization_id = current_org()');
--> statement-breakpoint
-- What a decision means, for finding it from other projects. Made from the sentence
-- after it is stored; `meant` says of which wording, so a corrected one is made anew.
CREATE TABLE IF NOT EXISTS "project_decision_meanings" (
  "decision_id" uuid PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "meant" text NOT NULL,
  "embedding" real[] NOT NULL,
  "embedding_model" text NOT NULL,
  CONSTRAINT project_decision_meanings_decision_fk
    FOREIGN KEY ("decision_id") REFERENCES "project_decisions"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_decision_meanings_organization_id" ON "project_decision_meanings" ("organization_id");
--> statement-breakpoint
SELECT secure_table('project_decision_meanings', 'organization_id = current_org()');
--> statement-breakpoint
-- After secure_table, which grants them. A cascade from the project still deletes: it runs as the owner.
DO $$ BEGIN
  EXECUTE format('REVOKE DELETE ON project_decisions FROM %I', rls_role('rw'));
  EXECUTE format('REVOKE UPDATE, DELETE ON project_decision_sources, project_decision_events FROM %I', rls_role('rw'));
  EXECUTE format('GRANT UPDATE (removed_revision, open_to_project) ON project_decision_sources TO %I', rls_role('rw'));
END $$;
