-- Reverse 0315. ORDER: roll the frontend back first; the build before 0315
-- reads these tables.
--
-- LOSSY: the tables come back empty, as 0287 and 0292 made them. The
-- Anmerkungen that were findings and every plan check are gone for good. The
-- `plan-checks` platform skill is not restored: apply 0294 again to seed it.
CREATE TABLE IF NOT EXISTS "plan_checks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "title" text NOT NULL,
  "purpose" text,
  "focus" text[],
  "status" text DEFAULT 'planned' NOT NULL,
  "started_by" text NOT NULL,
  "started_by_kind" text NOT NULL,
  "confirmed_by" text,
  "conversation_id" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "started_at" timestamp with time zone,
  "finished_at" timestamp with time zone,
  "summary" text,
  CONSTRAINT plan_checks_project_fkey
    FOREIGN KEY ("project_id", "organization_id")
    REFERENCES "projects" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT plan_checks_conversation_fkey
    FOREIGN KEY ("conversation_id") REFERENCES "conversations" ("id") ON DELETE SET NULL,
  CONSTRAINT plan_checks_id_organization_key UNIQUE ("id", "organization_id"),
  CONSTRAINT plan_checks_id_organization_project_key UNIQUE ("id", "organization_id", "project_id"),
  CONSTRAINT plan_checks_status_known
    CHECK ("status" IN ('planned', 'running', 'done', 'cancelled')),
  CONSTRAINT plan_checks_started_by_kind_known
    CHECK ("started_by_kind" IN ('person', 'agent')),
  CONSTRAINT plan_checks_title_length
    CHECK (char_length(btrim("title")) BETWEEN 1 AND 200),
  CONSTRAINT plan_checks_purpose_length
    CHECK ("purpose" IS NULL OR char_length(btrim("purpose")) BETWEEN 1 AND 300),
  CONSTRAINT plan_checks_summary_length
    CHECK ("summary" IS NULL OR char_length(btrim("summary")) BETWEEN 1 AND 4000),
  -- No focus means general: everything the files show.
  CONSTRAINT plan_checks_focus_known
    CHECK ("focus" IS NULL OR (cardinality("focus") BETWEEN 1 AND 5 AND "focus" <@ ARRAY['dimensions', 'areas', 'fire_escape', 'accessibility', 'openings']::text[])),
  -- A person's start is the confirmation: it exists exactly when the check began.
  CONSTRAINT plan_checks_confirmation_complete
    CHECK (("confirmed_by" IS NULL) = ("started_at" IS NULL)),
  CONSTRAINT plan_checks_started_when_running
    CHECK ("status" NOT IN ('running', 'done') OR "started_at" IS NOT NULL),
  CONSTRAINT plan_checks_planned_not_started
    CHECK ("status" <> 'planned' OR ("started_at" IS NULL AND "finished_at" IS NULL)),
  CONSTRAINT plan_checks_finished_when_ended
    CHECK (("status" IN ('done', 'cancelled')) = ("finished_at" IS NOT NULL)),
  CONSTRAINT plan_checks_finished_after_start
    CHECK ("finished_at" IS NULL OR "started_at" IS NULL OR "finished_at" >= "started_at"),
  CONSTRAINT plan_checks_summary_when_ended
    CHECK ("summary" IS NULL OR "status" IN ('done', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "plan_checks_project_recent_idx"
  ON "plan_checks" ("organization_id", "project_id", "created_at" DESC);
--> statement-breakpoint
COMMENT ON TABLE "plan_checks" IS
  'A plan check: a check of plans a person confirms by starting it, worked by the agent in a project conversation. Its files, check points and findings are in plan_check_documents, plan_check_points and plan_check_findings.';
--> statement-breakpoint
SELECT grid_secure_table('plan_checks', 'organization_id = grid_current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "plan_check_documents" (
  "check_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "position" integer NOT NULL,
  "role" text NOT NULL,
  "pages" integer[],
  "note" text,
  CONSTRAINT plan_check_documents_pkey PRIMARY KEY ("check_id", "document_id"),
  CONSTRAINT plan_check_documents_check_fkey
    FOREIGN KEY ("check_id", "organization_id", "project_id")
    REFERENCES "plan_checks" ("id", "organization_id", "project_id") ON DELETE CASCADE,
  CONSTRAINT plan_check_documents_document_fkey
    FOREIGN KEY ("document_id", "project_id")
    REFERENCES "documents" ("id", "project_id") ON DELETE CASCADE,
  CONSTRAINT plan_check_documents_version_fkey
    FOREIGN KEY ("version_id", "document_id")
    REFERENCES "document_versions" ("id", "document_id") ON DELETE CASCADE,
  CONSTRAINT plan_check_documents_position_key UNIQUE ("check_id", "position"),
  CONSTRAINT plan_check_documents_role_known
    CHECK ("role" IN ('subject', 'reference')),
  CONSTRAINT plan_check_documents_position_positive
    CHECK ("position" >= 1),
  CONSTRAINT plan_check_documents_pages_valid
    CHECK ("pages" IS NULL OR (cardinality("pages") BETWEEN 1 AND 2000 AND 1 <= ALL ("pages"))),
  CONSTRAINT plan_check_documents_note_length
    CHECK ("note" IS NULL OR char_length(btrim("note")) BETWEEN 1 AND 300)
);
--> statement-breakpoint
SELECT grid_secure_table('plan_check_documents', 'organization_id = grid_current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "plan_check_points" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "check_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "position" integer NOT NULL,
  "text" text NOT NULL,
  "outcome" text DEFAULT 'planned' NOT NULL,
  "reason" text,
  CONSTRAINT plan_check_points_check_fkey
    FOREIGN KEY ("check_id", "organization_id")
    REFERENCES "plan_checks" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT plan_check_points_position_key UNIQUE ("check_id", "position"),
  CONSTRAINT plan_check_points_position_positive CHECK ("position" >= 1),
  CONSTRAINT plan_check_points_text_length
    CHECK (char_length(btrim("text")) BETWEEN 1 AND 300),
  CONSTRAINT plan_check_points_outcome_known
    CHECK ("outcome" IN ('planned', 'checked', 'not_checked', 'undecidable')),
  -- The coverage list: a point not checked or not decidable says why, and only those do.
  CONSTRAINT plan_check_points_reason_when_open
    CHECK (("outcome" IN ('not_checked', 'undecidable')) = ("reason" IS NOT NULL)),
  CONSTRAINT plan_check_points_reason_length
    CHECK ("reason" IS NULL OR char_length(btrim("reason")) BETWEEN 1 AND 500)
);
--> statement-breakpoint
SELECT grid_secure_table('plan_check_points', 'organization_id = grid_current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "plan_check_findings" (
  "check_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "annotation_id" uuid NOT NULL,
  CONSTRAINT plan_check_findings_pkey PRIMARY KEY ("check_id", "annotation_id"),
  CONSTRAINT plan_check_findings_check_fkey
    FOREIGN KEY ("check_id", "organization_id")
    REFERENCES "plan_checks" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT plan_check_findings_annotation_fkey
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations" ("id") ON DELETE CASCADE,
  -- A finding belongs to one plan check.
  CONSTRAINT plan_check_findings_annotation_key UNIQUE ("annotation_id")
);
--> statement-breakpoint
SELECT grid_secure_table('plan_check_findings', 'organization_id = grid_current_org()');
--> statement-breakpoint
-- A plan check that met a finding set aside earlier and did not raise it again.
-- Written when a finding is held back on a file of a running check; the check's
-- page lists them. The reason and who set it aside are read from the mark,
-- never copied.
CREATE TABLE IF NOT EXISTS "plan_check_not_raised" (
  "check_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "annotation_id" uuid NOT NULL,
  CONSTRAINT plan_check_not_raised_pkey PRIMARY KEY ("check_id", "annotation_id"),
  CONSTRAINT plan_check_not_raised_check_fkey
    FOREIGN KEY ("check_id", "organization_id")
    REFERENCES "plan_checks" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT plan_check_not_raised_annotation_fkey
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations" ("id") ON DELETE CASCADE
);
--> statement-breakpoint
SELECT grid_secure_table('plan_check_not_raised', 'organization_id = grid_current_org()');
