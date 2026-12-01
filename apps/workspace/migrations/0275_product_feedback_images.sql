-- 0275: product_feedback_images, the images a member puts into feedback.
--
-- ## Why
--
-- A report and a reply are rich text, and a member pastes screenshots into
-- them. A screenshot shows what the office works on: plans, client names,
-- addresses. It cannot be masked the way the text is, and PostHog serves every
-- image it stores to anyone holding the link. So the images stay in the
-- reporting office's own bucket, and the Support ticket carries only links to
-- them, which open behind the app's login.
--
-- ## The rows
--
-- One per uploaded image: who uploaded it, in which organization, where the
-- bytes are (bucket and key), and, once a report or a reply that names it was
-- sent, the report it belongs to (`report_id`). An image whose `report_id` is
-- still NULL was uploaded and never sent; only its uploader can read it. The
-- row is what decides who may read the bytes: the uploader, an office admin for
-- a sent image of their office, platform staff for a sent image of any office.
--
-- ## RLS
--
-- Tenant data keyed by the organization it was uploaded from, like
-- `product_feedback` (0100). Platform staff read across tenants under the
-- audited platform bypass.

CREATE TABLE IF NOT EXISTS "product_feedback_images" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "report_id" uuid REFERENCES "product_feedback"("id") ON DELETE CASCADE,
  "bucket" text NOT NULL,
  "storage_key" text NOT NULL,
  "content_type" text NOT NULL,
  "bytes" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "product_feedback_images_content_type"
    CHECK ("content_type" IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp')),
  CONSTRAINT "product_feedback_images_bytes" CHECK ("bytes" > 0 AND "bytes" <= 10000000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_feedback_images_report_idx"
  ON "product_feedback_images" USING btree ("report_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_feedback_images_org_user_idx"
  ON "product_feedback_images" USING btree ("organization_id", "user_id");
--> statement-breakpoint
COMMENT ON TABLE "product_feedback_images" IS
  'Images a member put into product feedback, stored in the office bucket. report_id NULL: uploaded, never sent. Tenant data; platform staff read sent ones under the platform bypass.';
--> statement-breakpoint
SELECT grid_secure_table('product_feedback_images', 'organization_id = grid_current_org()');
