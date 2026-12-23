-- 0363: our copy of the public registry of MCP servers, for the directory people pick a connector from (ADR-0232).
--
-- Platform-wide rows of public data, no office's: every session reads them, only the recurring reading and the
-- lookup of a picture write them, as the platform role (`secure_platform_table`).
--
-- `connector_directory_entries` holds the servers a person can connect to from here, by their registry name.
-- `publisher_proven` says that the publisher proved to own the domain of the address. Where not, the entry holds nothing
-- the publisher wrote but its registry name, which no answer shows; a check keeps it so.
-- `words` is filled by the application (`bff/connectors/directory/words.ts`): names under weight A, the rest under D.
-- `order_in_domain` too (`listing.ts`): it sorts the entries of one domain, the one to show first.
-- `popularity` is the rank of the entry's domain in a public ranking of websites; without one it is unranked.
-- `connector_directory_icons` holds a picture once somebody looked at the entry; a row without an image says there is none.
-- Its `domain` is the entry's when the picture was found: an entry that moves to another domain does not take it along.
-- `connector_directory_reading` is one row: how far the reading of both sources has come.
--
-- Locks: only new, empty tables.
CREATE TABLE IF NOT EXISTS "connector_directory_entries" (
  "id" text PRIMARY KEY NOT NULL,
  "publisher_proven" boolean NOT NULL,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "domain" text NOT NULL,
  "label" text NOT NULL,
  "url" text NOT NULL,
  "sign_in" text NOT NULL,
  "website_url" text,
  "icons" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "order_in_domain" text NOT NULL,
  "words" tsvector NOT NULL,
  "popularity" integer,
  CONSTRAINT connector_directory_entries_unproven_says_nothing CHECK (
    "publisher_proven" OR ("description" = '' AND "sign_in" = 'automatic' AND "website_url" IS NULL AND "icons" = '[]'::jsonb)
  ),
  CONSTRAINT connector_directory_entries_sign_in_known CHECK ("sign_in" IN ('automatic', 'key')),
  CONSTRAINT connector_directory_entries_title_length CHECK (char_length("title") BETWEEN 1 AND 80),
  CONSTRAINT connector_directory_entries_url_length CHECK (char_length("url") BETWEEN 1 AND 2000),
  CONSTRAINT connector_directory_entries_icons_list CHECK (jsonb_typeof("icons") = 'array')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_connector_directory_entries_words" ON "connector_directory_entries" USING gin ("words");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_connector_directory_entries_label" ON "connector_directory_entries" ("label");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_connector_directory_entries_domain" ON "connector_directory_entries" ("domain");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_connector_directory_entries_popularity"
  ON "connector_directory_entries" ("popularity", "id") WHERE "popularity" IS NOT NULL;
--> statement-breakpoint
SELECT secure_platform_table('connector_directory_entries');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "connector_directory_icons" (
  "entry_id" text NOT NULL,
  "domain" text NOT NULL,
  "image" bytea,
  "type" text,
  "version" text,
  "named_by_server" boolean DEFAULT false NOT NULL,
  "looked_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT connector_directory_icons_pk PRIMARY KEY ("entry_id", "domain"),
  CONSTRAINT connector_directory_icons_entry_fk
    FOREIGN KEY ("entry_id") REFERENCES "connector_directory_entries"("id") ON DELETE CASCADE,
  CONSTRAINT connector_directory_icons_complete CHECK (num_nonnulls("image", "type", "version") IN (0, 3)),
  CONSTRAINT connector_directory_icons_small CHECK (octet_length("image") <= 262144)
);
--> statement-breakpoint
SELECT secure_platform_table('connector_directory_icons');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "connector_directory_reading" (
  "id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
  "cursor" text,
  "pass_started_at" timestamp with time zone,
  "pass_finished_at" timestamp with time zone,
  "changes_read_until" timestamp with time zone,
  "ranking_tried_at" timestamp with time zone,
  "ranking_read_at" timestamp with time zone,
  CONSTRAINT connector_directory_reading_one_row CHECK ("id" = 1),
  CONSTRAINT connector_directory_reading_pass_complete CHECK (("cursor" IS NULL) = ("pass_started_at" IS NULL))
);
--> statement-breakpoint
SELECT secure_platform_table('connector_directory_reading');
