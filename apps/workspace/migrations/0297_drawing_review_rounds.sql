-- A review of a drawing is a round with people in it, and every item on the
-- sheet waits on one of them (ADR-0210).
--
-- * `drawing_reviews`: one round on one document, with the day it is due. At
--   most one round of a document is open; closing it keeps the row, so the
--   revision list can say "review closed 11 Dec".
-- * `drawing_review_people`: who is in the round and what they do in it:
--   `reviews`, `drafts`, `responds` (owes a response to the revision) or
--   `follows`. `label` is the trade a guest is shown by ("Structural"). A
--   person is an office member's WorkOS id or a guest's id; `external` says
--   which. A response is stored on the person's row.
-- * `document_annotations` gains what the round needs on an item: a title, who
--   outside the office may see it (`shared_with`: guest ids or '*' for every
--   guest of the round; empty is office only), the drafter's "done" and when
--   it was sent back to who raised it, and a change's facts.
-- * `annotation_notes`: who noted a change. A change is an item nobody asked
--   for; each person notes it once.
-- * `review_visits`: when a person last opened a document's review, so the
--   panel can say what is new since.
-- * `review_guests`: a person outside the office, with no account, who comes
--   into one sheet's review by link. Their id is `guest_<uuid>`, kept apart
--   from WorkOS ids so a guest can never be mistaken for a member.
CREATE TABLE IF NOT EXISTS "review_guests" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "name" text NOT NULL,
  "email" text,
  "company" text,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT review_guests_id_shape CHECK ("id" ~ '^guest_[0-9a-f-]{36}$'),
  CONSTRAINT review_guests_name_bounded CHECK (char_length(btrim("name")) BETWEEN 1 AND 120),
  CONSTRAINT review_guests_email_bounded CHECK ("email" IS NULL OR char_length("email") BETWEEN 3 AND 320),
  CONSTRAINT review_guests_company_bounded CHECK ("company" IS NULL OR char_length(btrim("company")) BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_guests_organization" ON "review_guests" ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_review_guests_email"
  ON "review_guests" ("organization_id", lower("email")) WHERE "email" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('review_guests', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "drawing_reviews" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid,
  "due_on" date,
  "note" text,
  "started_by" text NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "closed_by" text,
  "closed_at" timestamp with time zone,
  CONSTRAINT drawing_reviews_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT drawing_reviews_version_fk
    FOREIGN KEY ("version_id") REFERENCES "document_versions"("id") ON DELETE SET NULL,
  CONSTRAINT drawing_reviews_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT drawing_reviews_closing_complete CHECK (("closed_by" IS NULL) = ("closed_at" IS NULL)),
  CONSTRAINT drawing_reviews_note_bounded CHECK ("note" IS NULL OR char_length(btrim("note")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_drawing_reviews_open"
  ON "drawing_reviews" ("document_id") WHERE "closed_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drawing_reviews_document" ON "drawing_reviews" ("organization_id", "document_id");
--> statement-breakpoint
SELECT secure_table('drawing_reviews', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "drawing_review_people" (
  "review_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "person_id" text NOT NULL,
  "name" text NOT NULL,
  "role" text NOT NULL,
  "label" text,
  "external" boolean DEFAULT false NOT NULL,
  "response" text,
  "response_note" text,
  "responded_at" timestamp with time zone,
  "added_by" text NOT NULL,
  "added_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("review_id", "person_id"),
  CONSTRAINT drawing_review_people_review_fk
    FOREIGN KEY ("review_id", "organization_id") REFERENCES "drawing_reviews"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT drawing_review_people_role_known CHECK ("role" IN ('reviews', 'drafts', 'responds', 'follows')),
  CONSTRAINT drawing_review_people_name_bounded CHECK (char_length(btrim("name")) BETWEEN 1 AND 120),
  CONSTRAINT drawing_review_people_label_bounded CHECK ("label" IS NULL OR char_length(btrim("label")) BETWEEN 1 AND 40),
  CONSTRAINT drawing_review_people_response_known
    CHECK ("response" IS NULL OR "response" IN ('no_comments', 'comments_proceed', 'comments_revise')),
  CONSTRAINT drawing_review_people_response_complete CHECK (("response" IS NULL) = ("responded_at" IS NULL)),
  CONSTRAINT drawing_review_people_response_note_bounded
    CHECK ("response_note" IS NULL OR ("response" IS NOT NULL AND char_length(btrim("response_note")) BETWEEN 1 AND 2000)),
  -- Only who owes a response gives one.
  CONSTRAINT drawing_review_people_response_by_responder CHECK ("response" IS NULL OR "role" = 'responds')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drawing_review_people_person" ON "drawing_review_people" ("organization_id", "person_id");
--> statement-breakpoint
SELECT secure_table('drawing_review_people', 'organization_id = current_org()');
--> statement-breakpoint
ALTER TABLE "document_annotations"
  ADD COLUMN IF NOT EXISTS "title" text,
  ADD COLUMN IF NOT EXISTS "shared_with" text[] DEFAULT '{}'::text[] NOT NULL,
  ADD COLUMN IF NOT EXISTS "done_by" text,
  ADD COLUMN IF NOT EXISTS "done_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "done_how" text,
  ADD COLUMN IF NOT EXISTS "done_in" text,
  ADD COLUMN IF NOT EXISTS "sent_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "change" jsonb;
--> statement-breakpoint
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_title_length
    CHECK ("title" IS NULL OR char_length(btrim("title")) BETWEEN 1 AND 120),
  ADD CONSTRAINT document_annotations_shared_with_bounded
    CHECK (cardinality("shared_with") <= 50),
  ADD CONSTRAINT document_annotations_done_complete
    CHECK (("done_by" IS NULL) = ("done_at" IS NULL)),
  ADD CONSTRAINT document_annotations_done_how_known
    CHECK ("done_how" IS NULL OR ("done_at" IS NOT NULL AND "done_how" IN ('changed', 'no_change'))),
  -- Done is a step of open work, kept once who raised it confirms; a dismissed item was never done.
  ADD CONSTRAINT document_annotations_done_while_open
    CHECK ("done_at" IS NULL OR "status" IN ('open', 'resolved')),
  -- Where a guest fixed it: "M-102, issued 9 Dec".
  ADD CONSTRAINT document_annotations_done_in_bounded
    CHECK ("done_in" IS NULL OR ("done_at" IS NOT NULL AND char_length(btrim("done_in")) BETWEEN 1 AND 120)),
  ADD CONSTRAINT document_annotations_sent_after_done
    CHECK ("sent_at" IS NULL OR "done_at" IS NOT NULL),
  ADD CONSTRAINT document_annotations_change_shape
    CHECK ("change" IS NULL OR jsonb_typeof("change") = 'object');
--> statement-breakpoint
-- A change is an item ARCHOS found in a new revision that nobody asked for. It
-- is open without a person behind it: each person notes it, nobody accepts it.
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS document_annotations_kind_known;
--> statement-breakpoint
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_kind_known CHECK ("kind" IN ('hint', 'question', 'defect', 'change'));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS document_annotations_agent_needs_a_person;
--> statement-breakpoint
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_agent_needs_a_person
    CHECK ("author_kind" = 'person' OR "status" IN ('proposed', 'dismissed') OR "accepted_by" IS NOT NULL OR "kind" = 'change');
--> statement-breakpoint
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_change_is_found
    CHECK (("kind" = 'change') = ("change" IS NOT NULL) AND ("kind" <> 'change' OR "author_kind" <> 'person'));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "annotation_notes" (
  "annotation_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "person_id" text NOT NULL,
  "noted_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("annotation_id", "person_id"),
  CONSTRAINT annotation_notes_annotation_fk
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_annotation_notes_organization" ON "annotation_notes" ("organization_id");
--> statement-breakpoint
SELECT secure_table('annotation_notes', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "review_visits" (
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "person_id" text NOT NULL,
  "visited_at" timestamp with time zone DEFAULT now() NOT NULL,
  "previous_at" timestamp with time zone,
  PRIMARY KEY ("document_id", "person_id"),
  CONSTRAINT review_visits_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_visits_organization" ON "review_visits" ("organization_id");
--> statement-breakpoint
SELECT secure_table('review_visits', 'organization_id = current_org()');
