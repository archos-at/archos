-- The office runs its review meeting on a set of sheets and writes the minutes
-- from it (ADR-0211).
--
-- * `review_meetings`: one meeting, started on one sheet, walking the sheets in
--   `document_ids` in that order. Running while `ended_at` is null; at most one
--   runs from a sheet.
-- * `review_meeting_people`: who was asked to the meeting, office members by
--   WorkOS id and guests by `guest_<uuid>`, and whether they are `present`.
--   While anyone `external` is present, office-only items are not on screen.
-- * `review_meeting_records`: what the meeting recorded on one item: the
--   decision, who acts and by when, or that it was closed without a change.
--   Recording an item twice in one meeting keeps the last.
-- * `review_minutes`: minutes as they stood when written (`content`, the
--   office copy), who they went to, and when they were sent. The external copy
--   is derived from it by leaving out what is office only.
CREATE TABLE IF NOT EXISTS "review_meetings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "document_ids" uuid[] NOT NULL,
  "started_by" text NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "ended_by" text,
  "ended_at" timestamp with time zone,
  CONSTRAINT review_meetings_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT review_meetings_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT review_meetings_ending_complete CHECK (("ended_by" IS NULL) = ("ended_at" IS NULL)),
  CONSTRAINT review_meetings_set_bounded CHECK (cardinality("document_ids") BETWEEN 1 AND 50),
  CONSTRAINT review_meetings_set_holds_start CHECK ("document_id" = ANY ("document_ids"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_review_meetings_running"
  ON "review_meetings" ("document_id") WHERE "ended_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_meetings_sheets" ON "review_meetings" USING gin ("document_ids");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_meetings_organization" ON "review_meetings" ("organization_id", "started_at" DESC);
--> statement-breakpoint
SELECT secure_table('review_meetings', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "review_meeting_people" (
  "meeting_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "person_id" text NOT NULL,
  "name" text NOT NULL,
  "label" text,
  "external" boolean DEFAULT false NOT NULL,
  "present" boolean DEFAULT true NOT NULL,
  PRIMARY KEY ("meeting_id", "person_id"),
  CONSTRAINT review_meeting_people_meeting_fk
    FOREIGN KEY ("meeting_id", "organization_id") REFERENCES "review_meetings"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT review_meeting_people_name_bounded CHECK (char_length(btrim("name")) BETWEEN 1 AND 120),
  CONSTRAINT review_meeting_people_label_bounded CHECK ("label" IS NULL OR char_length(btrim("label")) BETWEEN 1 AND 40)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_meeting_people_organization" ON "review_meeting_people" ("organization_id");
--> statement-breakpoint
SELECT secure_table('review_meeting_people', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "review_meeting_records" (
  "meeting_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "annotation_id" uuid NOT NULL,
  "document_id" uuid NOT NULL,
  "decision" text,
  "assignee_id" text,
  "due_on" date,
  "closed" boolean DEFAULT false NOT NULL,
  "recorded_by" text NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("meeting_id", "annotation_id"),
  CONSTRAINT review_meeting_records_meeting_fk
    FOREIGN KEY ("meeting_id", "organization_id") REFERENCES "review_meetings"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT review_meeting_records_annotation_fk
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations"("id") ON DELETE CASCADE,
  CONSTRAINT review_meeting_records_decision_bounded
    CHECK ("decision" IS NULL OR char_length(btrim("decision")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_meeting_records_document" ON "review_meeting_records" ("organization_id", "document_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_meeting_records_annotation" ON "review_meeting_records" ("annotation_id");
--> statement-breakpoint
SELECT secure_table('review_meeting_records', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "review_minutes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "review_id" uuid,
  "meeting_id" uuid,
  "as_of" timestamp with time zone NOT NULL,
  "content" jsonb NOT NULL,
  "distribution" text[] DEFAULT '{}'::text[] NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sent_by" text,
  "sent_at" timestamp with time zone,
  CONSTRAINT review_minutes_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT review_minutes_review_fk
    FOREIGN KEY ("review_id") REFERENCES "drawing_reviews"("id") ON DELETE SET NULL,
  CONSTRAINT review_minutes_meeting_fk
    FOREIGN KEY ("meeting_id") REFERENCES "review_meetings"("id") ON DELETE SET NULL,
  CONSTRAINT review_minutes_sending_complete CHECK (("sent_by" IS NULL) = ("sent_at" IS NULL)),
  CONSTRAINT review_minutes_content_shape CHECK (jsonb_typeof("content") = 'object'),
  CONSTRAINT review_minutes_distribution_bounded CHECK (cardinality("distribution") <= 60)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_minutes_document" ON "review_minutes" ("organization_id", "document_id", "created_at" DESC);
--> statement-breakpoint
SELECT secure_table('review_minutes', 'organization_id = current_org()');
