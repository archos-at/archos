-- Drawings on a plan: what people and the agent draw over a page, apart from
-- Anmerkungen. A drawing belongs to ONE version of a document, so a new version
-- starts clean and the drawings of the older one stay with it.
--
-- * `form` says how `elements` are written: `scene` is an Excalidraw scene in
--   thousandths of the page width; `skeleton` is the short form the agent
--   writes, x in thousandths of the page width and y of the page height.
-- * `copied_from_id` names the drawing of an older version this one was copied
--   from; the unique index keeps a second copy from doubling it.
-- * `revision` counts the saves, so two tabs of one person cannot both win.
CREATE TABLE IF NOT EXISTS "plan_drawings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "page" integer NOT NULL,
  "form" text NOT NULL,
  "elements" jsonb NOT NULL,
  "title" text,
  "author_kind" text NOT NULL,
  "created_by" text NOT NULL,
  "copied_from_id" uuid,
  "revision" integer DEFAULT 1 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT plan_drawings_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT plan_drawings_version_fk
    FOREIGN KEY ("version_id", "document_id") REFERENCES "document_versions"("id", "document_id") ON DELETE CASCADE,
  CONSTRAINT plan_drawings_copied_from_fk
    FOREIGN KEY ("copied_from_id") REFERENCES "plan_drawings"("id") ON DELETE SET NULL,
  CONSTRAINT plan_drawings_form_known CHECK ("form" IN ('scene', 'skeleton')),
  CONSTRAINT plan_drawings_author_known CHECK ("author_kind" IN ('person', 'agent')),
  CONSTRAINT plan_drawings_page_positive CHECK ("page" BETWEEN 1 AND 100000),
  CONSTRAINT plan_drawings_title_bounded CHECK (char_length("title") <= 120),
  CONSTRAINT plan_drawings_elements_listed CHECK (
    jsonb_typeof("elements") = 'array' AND jsonb_array_length("elements") BETWEEN 1 AND 5000
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_plan_drawings_version" ON "plan_drawings" ("organization_id", "version_id", "page");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_plan_drawings_document" ON "plan_drawings" ("document_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_plan_drawings_copy"
  ON "plan_drawings" ("version_id", "copied_from_id") WHERE "copied_from_id" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('plan_drawings', 'organization_id = current_org()');
