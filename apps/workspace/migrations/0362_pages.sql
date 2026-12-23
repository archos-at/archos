-- 0361: pages people write in the workspace.
--
-- A page is an ordinary Markdown document. `pages` holds what only a page has:
-- the page it was made in, when its working draft settles into the current
-- version, and what keeps it from settling. `page_links` holds which document
-- a page names, for the list of pages that name this one.
--
-- Locks: the keys take SHARE ROW EXCLUSIVE on `documents` until the commit, so
-- writes there wait and reads do not. The new tables are empty.
CREATE TABLE IF NOT EXISTS "pages" (
  "document_id" uuid PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "parent_document_id" uuid,
  "settles_at" timestamp with time zone,
  "held" jsonb,
  "edited_by" text NOT NULL,
  "edited_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT pages_document_fk
    FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE,
  CONSTRAINT pages_parent_fk
    FOREIGN KEY ("parent_document_id") REFERENCES "documents"("id") ON DELETE SET NULL,
  CONSTRAINT pages_not_its_own_parent CHECK ("parent_document_id" IS DISTINCT FROM "document_id"),
  CONSTRAINT pages_held_does_not_settle CHECK ("held" IS NULL OR "settles_at" IS NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pages_organization_id" ON "pages" ("organization_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pages_parent" ON "pages" ("parent_document_id") WHERE "parent_document_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pages_settles_at" ON "pages" ("settles_at") WHERE "settles_at" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "page_links" (
  "source_document_id" uuid NOT NULL,
  "target_document_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  CONSTRAINT page_links_pk PRIMARY KEY ("source_document_id", "target_document_id"),
  CONSTRAINT page_links_source_fk
    FOREIGN KEY ("source_document_id") REFERENCES "documents"("id") ON DELETE CASCADE,
  CONSTRAINT page_links_target_fk
    FOREIGN KEY ("target_document_id") REFERENCES "documents"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_page_links_target" ON "page_links" ("target_document_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_page_links_organization_id" ON "page_links" ("organization_id");
--> statement-breakpoint
SELECT secure_table('pages', 'organization_id = current_org()');
--> statement-breakpoint
SELECT secure_table('page_links', 'organization_id = current_org()');
