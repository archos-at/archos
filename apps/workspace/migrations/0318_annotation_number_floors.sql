-- The highest number a document's Anmerkungen ever reached, kept before any row is removed, so a number is never given twice.
CREATE TABLE IF NOT EXISTS "annotation_number_floors" (
  "document_id" uuid PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "floor" integer NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT annotation_number_floors_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT annotation_number_floors_floor_positive CHECK ("floor" >= 0)
);
CREATE INDEX IF NOT EXISTS "idx_annotation_number_floors_org" ON "annotation_number_floors" ("organization_id");
SELECT secure_table('annotation_number_floors', 'organization_id = current_org()');
