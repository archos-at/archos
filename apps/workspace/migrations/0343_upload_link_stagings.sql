-- 0343: one row per upload link (POST /api/documents/upload-links).
--
-- The row is what makes a link work once and what lets a sweep find the bytes
-- the link staged under `upload.<userId>` in the file service, which cannot
-- list a home by age. `staged_at` is set by the one PUT that may store bytes;
-- `filed_at` by the one document-upload that files them. The `upload-link-sweep`
-- Hatchet task forgets the staged copy and deletes the row once `expires_at`
-- plus a margin has passed, so an abandoned upload stops counting against the
-- office's quota.
CREATE TABLE IF NOT EXISTS "upload_link_stagings" (
  "file_id" uuid PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "size" bigint NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "staged_at" timestamp with time zone,
  "filed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT upload_link_stagings_size_positive CHECK ("size" > 0),
  CONSTRAINT upload_link_stagings_filed_after_staged CHECK ("filed_at" IS NULL OR "staged_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "upload_link_stagings_expires_at_idx" ON "upload_link_stagings" ("expires_at");
--> statement-breakpoint
SELECT secure_table('upload_link_stagings', 'organization_id = current_org()');
