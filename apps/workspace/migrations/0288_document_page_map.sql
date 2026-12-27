-- 0288: document_page_map, what each page of an uploaded PDF is, read once at
-- ingest (the page map, ADR-0064 use 16). One row per page: the kind of page
-- (drawing, text, table, photo, form), the view a drawing shows (floor plan,
-- section, elevation, site plan, detail), the storey a floor plan names, the
-- box of the title block, and the drawing number, revision index and scale
-- printed in that box.
--
-- Its own table, not a column on `documents`: nothing else in this database is
-- per page (page text lives in object storage), and a sheet index is a query
-- across a project's pages ("which documents print EP-03?"), which a JSON blob
-- on each document row would make a scan of every row and ride along on every
-- document read.
--
-- `kind`, `view` and `title_block_*` are what the decision model answered at
-- or above its threshold; `drawing_number`, `revision_index`, `scale` and
-- `storey` are text read from the PDF's text layer inside that box (or, for a
-- storey, the page's own heading), never a model's reading. A value that was
-- not read is NULL. `sources` says, per value, where it came from and the
-- decision's probability, so a reader can tell a reading from a decision.
--
-- The foreign key carries the organization, so a row can only describe a
-- document of its own organization. No project column: the project is the document's, read by a join, so a
-- moved document never leaves a stale copy behind. Derived index data like
-- permit_records (0126): the ingest replaces a document's rows on every
-- reading, deleting the document deletes them, and a person never edits them.
CREATE TABLE IF NOT EXISTS "document_page_map" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "page" integer NOT NULL,
  "kind" text,
  "view" text,
  "storey" text,
  "title_block_x" double precision,
  "title_block_y" double precision,
  "title_block_w" double precision,
  "title_block_h" double precision,
  "drawing_number" text,
  "revision_index" text,
  "scale" text,
  "sources" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "model" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "document_page_map_document_fkey" FOREIGN KEY ("document_id", "organization_id")
    REFERENCES "documents" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT "document_page_map_page_key" UNIQUE ("document_id", "page"),
  CONSTRAINT "document_page_map_page_positive" CHECK ("page" BETWEEN 1 AND 100000),
  CONSTRAINT "document_page_map_kind_known" CHECK (
    "kind" IS NULL OR "kind" IN ('drawing', 'text', 'table', 'photo', 'form')
  ),
  CONSTRAINT "document_page_map_view_known" CHECK (
    "view" IS NULL OR "view" IN ('floor_plan', 'section', 'elevation', 'site_plan', 'detail')
  ),
  CONSTRAINT "document_page_map_view_on_a_drawing" CHECK ("view" IS NULL OR "kind" = 'drawing'),
  CONSTRAINT "document_page_map_title_block_whole" CHECK (
    ("title_block_x" IS NULL) = ("title_block_y" IS NULL)
    AND ("title_block_x" IS NULL) = ("title_block_w" IS NULL)
    AND ("title_block_x" IS NULL) = ("title_block_h" IS NULL)
  ),
  CONSTRAINT "document_page_map_title_block_on_page" CHECK (
    "title_block_x" IS NULL OR (
      "title_block_x" >= 0 AND "title_block_y" >= 0 AND "title_block_w" > 0 AND "title_block_h" > 0
      AND "title_block_x" + "title_block_w" <= 1.000001 AND "title_block_y" + "title_block_h" <= 1.000001
    )
  ),
  CONSTRAINT "document_page_map_lengths" CHECK (
    char_length(coalesce("storey", '')) <= 40
    AND char_length(coalesce("drawing_number", '')) <= 60
    AND char_length(coalesce("revision_index", '')) <= 16
    AND char_length(coalesce("scale", '')) <= 40
  ),
  CONSTRAINT "document_page_map_sources_object" CHECK (jsonb_typeof("sources") = 'object')
);
--> statement-breakpoint
COMMENT ON TABLE "document_page_map" IS
  'What each page of an uploaded PDF is, read once at ingest (0288, ADR-0064 use 16): kind and view decided, title block located, drawing number, index, scale and storey read from the text layer. Derived index data: a reading replaces the rows of a document, deleting the document deletes them.';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_page_map_organization_document_idx"
  ON "document_page_map" ("organization_id", "document_id");
--> statement-breakpoint
SELECT secure_table('document_page_map', 'organization_id = current_org()');
