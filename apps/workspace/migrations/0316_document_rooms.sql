-- Document rooms: every room of a page of a drawing, read once per version
-- and page, and a person's corrections of their outlines (the Flächen of
-- docs/design/document-workspace/flaechen-und-messen.md).
--
-- Reading a page's rooms is up to 20 seconds of linework and model work whose
-- answer only the page's bytes and its scale decide, so it is kept here once
-- per version and page, served to the view, the agent and an outside agent
-- alike, instead of read again for each of them.
--
-- * A page read belongs to ONE version of a document: a new version is other
--   bytes and is read afresh. `(version_id, document_id)` references the
--   version's own pair, so a row cannot name a version of another document.
-- * `document_room_pages` holds the state of one page's read. `generation`
--   counts the reads of that page: a read starts by raising it. The page's
--   rooms are those of `rooms_generation`, the last read that answered, so a
--   read that fails or is taken over leaves them standing. A read again (the
--   scale changed) writes a new generation beside the old one, so a
--   correction made on an old room keeps its row and is carried to the new one.
-- * `calibrations` names the active calibrations of the newest read,
--   `rooms_calibrations` those the shown rooms were measured with; when the
--   active ones change the page is stale and read again.
-- * `carry_from` is set in the same transaction that moves `rooms_generation`:
--   the corrections of the rooms from that generation on still wait to be
--   carried to the new rooms. A carry that stops halfway is taken up again by
--   the next open of the page, and clears it when done.
-- * A failed read is read again only when the engine was away: `attempts`
--   counts such failures in a row and `retry_at` says when the next may start.
-- * `document_rooms` are what the engine read: derived, never a person's word.
-- * `document_room_corrections` are a person's: an outline a writer drew over
--   the read one, measured on the page. The newest one not reverted is the
--   room's outline; reverting it („Rückgängig“) stamps who and when and keeps
--   the row. `revision` on the room counts both, so two people correcting one
--   room cannot both win.
CREATE TABLE IF NOT EXISTS "document_room_pages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "page" integer NOT NULL,
  "state" text NOT NULL,
  "generation" integer DEFAULT 1 NOT NULL,
  "calibrations" text DEFAULT '' NOT NULL,
  "scales" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "model_read" boolean DEFAULT false NOT NULL,
  "capped" boolean DEFAULT false NOT NULL,
  "reason" text,
  "trigger" text NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "read_at" timestamp with time zone,
  "rooms_generation" integer,
  "rooms_calibrations" text,
  "carry_from" integer,
  "attempts" integer DEFAULT 0 NOT NULL,
  "retry_at" timestamp with time zone,
  -- Pinned to the organization: a row can only name a document of its own tenant,
  -- whatever ids a caller passes (foreign keys are checked past row-level security).
  CONSTRAINT document_room_pages_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT document_room_pages_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT document_room_pages_version_fk
    FOREIGN KEY ("version_id", "document_id") REFERENCES "document_versions"("id", "document_id") ON DELETE CASCADE,
  -- `reading` while the engine reads; `read` with its rooms; `failed` when the
  -- engine could not be reached or answered nothing readable; `scan` for a page
  -- without linework; `too_dense` for a page past the engine's budget.
  CONSTRAINT document_room_pages_state_known CHECK ("state" IN ('reading', 'read', 'failed', 'scan', 'too_dense')),
  CONSTRAINT document_room_pages_trigger_known CHECK ("trigger" IN ('opened', 'agent', 'scale')),
  CONSTRAINT document_room_pages_page_positive CHECK ("page" BETWEEN 1 AND 100000),
  CONSTRAINT document_room_pages_generation_positive CHECK ("generation" >= 1),
  CONSTRAINT document_room_pages_read_stamped CHECK (("state" = 'reading') = ("read_at" IS NULL)),
  CONSTRAINT document_room_pages_reason_bounded CHECK (char_length("reason") <= 1000),
  CONSTRAINT document_room_pages_rooms_read CHECK ("rooms_generation" BETWEEN 1 AND "generation"),
  CONSTRAINT document_room_pages_rooms_measured CHECK (("rooms_generation" IS NULL) = ("rooms_calibrations" IS NULL)),
  CONSTRAINT document_room_pages_carry_older CHECK (
    "carry_from" IS NULL OR ("rooms_generation" IS NOT NULL AND "carry_from" < "rooms_generation")
  ),
  CONSTRAINT document_room_pages_attempts_counted CHECK ("attempts" >= 0),
  CONSTRAINT document_room_pages_retry_failed CHECK ("retry_at" IS NULL OR "state" = 'failed')
);
--> statement-breakpoint
-- One read per version and page: two people opening the page at once share it.
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_room_pages_page"
  ON "document_room_pages" ("organization_id", "version_id", "page");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_document_room_pages_document" ON "document_room_pages" ("document_id");
--> statement-breakpoint
SELECT secure_table('document_room_pages', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_rooms" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "page_id" uuid NOT NULL,
  "page" integer NOT NULL,
  "generation" integer NOT NULL,
  "position" integer NOT NULL,
  "label" text,
  "name" text,
  "use" text,
  "label_at" jsonb NOT NULL,
  "outline" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "alternative" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "method" text,
  "stamp" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "printed_area" text,
  "stamps_inside" integer DEFAULT 0 NOT NULL,
  "measurement" jsonb,
  "no_number" jsonb,
  "revision" integer DEFAULT 1 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT document_rooms_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT document_rooms_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT document_rooms_version_fk
    FOREIGN KEY ("version_id", "document_id") REFERENCES "document_versions"("id", "document_id") ON DELETE CASCADE,
  CONSTRAINT document_rooms_page_fk
    FOREIGN KEY ("page_id", "organization_id") REFERENCES "document_room_pages"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT document_rooms_method_known CHECK ("method" IN ('walls', 'weights')),
  CONSTRAINT document_rooms_position_known CHECK ("position" >= 0),
  CONSTRAINT document_rooms_revision_positive CHECK ("revision" >= 1),
  CONSTRAINT document_rooms_texts_bounded CHECK (
    char_length("label") <= 200 AND char_length("name") <= 200 AND char_length("printed_area") <= 200
  )
);
--> statement-breakpoint
-- The read: a page's rooms of one generation in the order the engine wrote them.
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_rooms_position"
  ON "document_rooms" ("organization_id", "page_id", "generation", "position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_document_rooms_document" ON "document_rooms" ("document_id");
--> statement-breakpoint
SELECT secure_table('document_rooms', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_room_corrections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "room_id" uuid NOT NULL,
  "outline" jsonb NOT NULL,
  "measurement" jsonb,
  "no_number" jsonb,
  -- What the correction was made against, to carry it to a later read: the
  -- room's label and the place it was printed.
  "premise" jsonb NOT NULL,
  "carried_from" uuid,
  "carry_outcome" text,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "reverted_at" timestamp with time zone,
  "reverted_by" text,
  CONSTRAINT document_room_corrections_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT document_room_corrections_version_fk
    FOREIGN KEY ("version_id", "document_id") REFERENCES "document_versions"("id", "document_id") ON DELETE CASCADE,
  CONSTRAINT document_room_corrections_room_fk
    FOREIGN KEY ("room_id", "organization_id") REFERENCES "document_rooms"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT document_room_corrections_carried_from_fk
    FOREIGN KEY ("carried_from") REFERENCES "document_room_corrections"("id") ON DELETE SET NULL,
  CONSTRAINT document_room_corrections_carry_known CHECK ("carry_outcome" IN ('applied')),
  CONSTRAINT document_room_corrections_carry_stamped CHECK (("carried_from" IS NULL) OR ("carry_outcome" IS NOT NULL)),
  CONSTRAINT document_room_corrections_revert_stamped CHECK (("reverted_at" IS NULL) = ("reverted_by" IS NULL))
);
--> statement-breakpoint
-- The room's outline: its newest correction not reverted.
CREATE INDEX IF NOT EXISTS "idx_document_room_corrections_room"
  ON "document_room_corrections" ("organization_id", "room_id", "created_at" DESC);
--> statement-breakpoint
-- A correction is carried onto a room once, however many carries run at once.
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_room_corrections_carried"
  ON "document_room_corrections" ("organization_id", "room_id", "carried_from") WHERE "carried_from" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_document_room_corrections_document" ON "document_room_corrections" ("document_id");
--> statement-breakpoint
SELECT secure_table('document_room_corrections', 'organization_id = current_org()');
