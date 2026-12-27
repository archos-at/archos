-- Drawing symbol sorting: which kinds of symbols a page of a drawing names,
-- and how the agent sorted every group of alike symbols on it into those kinds
-- (ADR-0064, use 14).
--
-- Counting on a page ("wie viele Steckdosen") first reads the page's legend
-- with a vision model and then asks a decision model to sort each group of
-- alike symbols into the kinds it names. That is 30 to 60 seconds of model
-- work whose answer only the page's bytes decide, so it is kept here once per
-- version and page, for every question and every pod, instead of in one
-- process's memo.
--
-- * A sorting belongs to ONE version of a document: a new version is other
--   bytes and is sorted afresh. `(version_id, document_id)` references the
--   version's own pair, so a row cannot name a version of another document.
-- * It is normalized into kinds, groups and each group's share of a kind, so a
--   share can only name a kind the same sorting holds (the FK), and a kind
--   name or a group fingerprint is unique within its page (the indexes).
-- * It is derived, never a person's word: the agent writes a whole page at a
--   time (`replaceSymbolSorting` deletes and inserts in one transaction), so
--   there is no lifecycle; a row is current until the page is sorted again or
--   its version is deleted.
-- * `position` keeps the order the agent wrote, which the read hands back: the
--   decision model's prompts and the answer's wording follow it.
CREATE TABLE IF NOT EXISTS "drawing_symbol_kinds" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "page" integer NOT NULL,
  "position" integer NOT NULL,
  "name" text NOT NULL,
  "looks" text NOT NULL,
  "role" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  -- Pinned to the organization: a row can only name a document of its own tenant,
  -- whatever ids a caller passes (foreign keys are checked past row-level security).
  CONSTRAINT drawing_symbol_kinds_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT drawing_symbol_kinds_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT drawing_symbol_kinds_version_fk
    FOREIGN KEY ("version_id", "document_id") REFERENCES "document_versions"("id", "document_id") ON DELETE CASCADE,
  -- What a kind is for the count: `counted` (a thing on the page to count),
  -- `mark` (a mark that is never counted, a section line or a north arrow),
  -- `asked` (the kind the question names when the legend names none).
  CONSTRAINT drawing_symbol_kinds_role_known CHECK ("role" IN ('counted', 'mark', 'asked')),
  CONSTRAINT drawing_symbol_kinds_page_positive CHECK ("page" BETWEEN 1 AND 100000),
  CONSTRAINT drawing_symbol_kinds_position_known CHECK ("position" >= 0),
  CONSTRAINT drawing_symbol_kinds_name_bounded CHECK (char_length("name") BETWEEN 1 AND 60),
  CONSTRAINT drawing_symbol_kinds_looks_bounded CHECK (char_length("looks") <= 200)
);
--> statement-breakpoint
-- A kind's name is how a group's share names it; two kinds that differ only by
-- case would make that ambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_drawing_symbol_kinds_name"
  ON "drawing_symbol_kinds" ("organization_id", "version_id", "page", lower("name"));
--> statement-breakpoint
-- The read: a page's kinds in the order they were written.
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_drawing_symbol_kinds_position"
  ON "drawing_symbol_kinds" ("organization_id", "version_id", "page", "position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drawing_symbol_kinds_document"
  ON "drawing_symbol_kinds" ("document_id");
--> statement-breakpoint
SELECT secure_table('drawing_symbol_kinds', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "drawing_symbol_groups" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "page" integer NOT NULL,
  "position" integer NOT NULL,
  "fingerprint" text NOT NULL,
  "nothing_share" double precision NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  -- Pinned to the organization: a row can only name a document of its own tenant,
  -- whatever ids a caller passes (foreign keys are checked past row-level security).
  CONSTRAINT drawing_symbol_groups_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT drawing_symbol_groups_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT drawing_symbol_groups_version_fk
    FOREIGN KEY ("version_id", "document_id") REFERENCES "document_versions"("id", "document_id") ON DELETE CASCADE,
  CONSTRAINT drawing_symbol_groups_page_positive CHECK ("page" BETWEEN 1 AND 100000),
  CONSTRAINT drawing_symbol_groups_position_known CHECK ("position" >= 0),
  CONSTRAINT drawing_symbol_groups_fingerprint_bounded CHECK (char_length("fingerprint") BETWEEN 1 AND 64),
  -- The share the decision model gave "none of the kinds": a group it would
  -- not sort is kept with it, never dropped (ADR-0064: it never withholds).
  CONSTRAINT drawing_symbol_groups_nothing_share CHECK ("nothing_share" BETWEEN 0 AND 1)
);
--> statement-breakpoint
-- The agent finds a group again by the fingerprint of its symbol's drawing.
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_drawing_symbol_groups_fingerprint"
  ON "drawing_symbol_groups" ("organization_id", "version_id", "page", "fingerprint");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_drawing_symbol_groups_position"
  ON "drawing_symbol_groups" ("organization_id", "version_id", "page", "position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drawing_symbol_groups_document"
  ON "drawing_symbol_groups" ("document_id");
--> statement-breakpoint
SELECT secure_table('drawing_symbol_groups', 'organization_id = current_org()');
--> statement-breakpoint
-- A group's share of one kind. Only the kinds a group has a share of have a
-- row; a missing kind is a share of 0.
CREATE TABLE IF NOT EXISTS "drawing_symbol_group_kinds" (
  "group_id" uuid NOT NULL,
  "kind_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "share" double precision NOT NULL,
  CONSTRAINT drawing_symbol_group_kinds_pkey PRIMARY KEY ("group_id", "kind_id"),
  -- A share carries its group's and its kind's organization, so a share planted
  -- under one tenant can never point into another's sorting.
  CONSTRAINT drawing_symbol_group_kinds_group_fk
    FOREIGN KEY ("group_id", "organization_id") REFERENCES "drawing_symbol_groups"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT drawing_symbol_group_kinds_kind_fk
    FOREIGN KEY ("kind_id", "organization_id") REFERENCES "drawing_symbol_kinds"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT drawing_symbol_group_kinds_share CHECK ("share" BETWEEN 0 AND 1)
);
--> statement-breakpoint
-- Deleting a page's kinds cascades here by kind; without it each kind is a scan.
CREATE INDEX IF NOT EXISTS "idx_drawing_symbol_group_kinds_kind"
  ON "drawing_symbol_group_kinds" ("kind_id");
--> statement-breakpoint
SELECT secure_table('drawing_symbol_group_kinds', 'organization_id = current_org()');
