-- Reverse 0309. ORDER: roll the frontend back first; the newer builds read and
-- write these columns. NOT lossless for bytes stored after the switch: they are
-- only in the file service, and their rows have no object key to go back to.
-- Such rows have to go, or be given a key by hand, before the NOT NULL and the
-- CHECKs below can be put back.
ALTER TABLE "bim_models"
  DROP COLUMN IF EXISTS "digest_file_id",
  DROP COLUMN IF EXISTS "source_file_id",
  DROP COLUMN IF EXISTS "index_file_id";
--> statement-breakpoint
ALTER TABLE "mail_imports" ALTER COLUMN "staging_key" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "mail_imports" ALTER COLUMN "staging_bucket" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "mail_imports" DROP COLUMN IF EXISTS "part_file_ids";
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" DROP CONSTRAINT IF EXISTS "mail_thread_entries_original_together";
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" DROP CONSTRAINT IF EXISTS "mail_thread_entries_archive_has_no_original";
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" DROP COLUMN IF EXISTS "original_file_id";
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" ADD CONSTRAINT "mail_thread_entries_archive_has_no_original"
  CHECK (("source" = 'archive') <= ("original_storage_key" IS NULL));
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" ADD CONSTRAINT "mail_thread_entries_original_together"
  CHECK (("original_storage_key" IS NULL) = ("original_bucket" IS NULL)
     AND ("original_storage_key" IS NULL) = ("original_sha256" IS NULL)
     AND ("original_storage_key" IS NULL) = ("original_bytes" IS NULL)
     AND ("original_storage_key" IS NULL) = ("original_scan_status" IS NULL));
--> statement-breakpoint
DROP INDEX IF EXISTS "inbound_mail_parts_ended_bytes_idx";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_suggestion_with_bytes";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_no_bytes_when_filed";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_bytes_while_open";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_name_with_bytes";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_message_has_no_object";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP COLUMN IF EXISTS "file_id";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_message_has_no_object"
  CHECK ("kind" = 'attachment' OR ("storage_key" IS NULL AND "filename" IS NULL));
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_name_with_bytes"
  CHECK ("storage_key" IS NOT NULL OR "filename" IS NULL);
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_bytes_while_open"
  CHECK ("kind" = 'message' OR "state" NOT IN ('waiting', 'filing') OR "storage_key" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_no_bytes_when_filed"
  CHECK ("state" <> 'filed' OR "storage_key" IS NULL OR "erasure_deferred_at" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_suggestion_with_bytes"
  CHECK ("suggestion" IS NULL OR (jsonb_typeof("suggestion") = 'object'
     AND ("storage_key" IS NOT NULL OR ("kind" = 'message' AND "state" <> 'filed'))));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbound_mail_parts_ended_bytes_idx"
  ON "inbound_mail_parts" ("ended_at") WHERE "storage_key" IS NOT NULL AND "state" IN ('dismissed', 'expired');
--> statement-breakpoint
ALTER TABLE "inbound_mails" DROP CONSTRAINT IF EXISTS "inbound_mails_ended_is_scrubbed";
--> statement-breakpoint
ALTER TABLE "inbound_mails" DROP CONSTRAINT IF EXISTS "inbound_mails_raw_while_received";
--> statement-breakpoint
ALTER TABLE "inbound_mails"
  DROP COLUMN IF EXISTS "read_file_id",
  DROP COLUMN IF EXISTS "raw_file_id";
--> statement-breakpoint
ALTER TABLE "inbound_mails" ALTER COLUMN "staging_bucket" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "inbound_mails" ADD CONSTRAINT "inbound_mails_raw_while_received"
  CHECK ("status" <> 'received' OR "raw_storage_key" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "inbound_mails" ADD CONSTRAINT "inbound_mails_ended_is_scrubbed"
  CHECK ("status" NOT IN ('settled', 'dropped') OR (
    "sender_address" IS NULL AND "sender_name" IS NULL AND "subject" IS NULL
    AND "base_subject" IS NULL AND "envelope_from" IS NULL
    AND "participants" = '[]'::jsonb AND "participant_domains" = '{}'::text[]
    AND "not_staged" = '[]'::jsonb
    AND ("raw_storage_key" IS NULL OR "erasure_deferred_at" IS NOT NULL OR "original_move_pending_at" IS NOT NULL)
    AND ("read_storage_key" IS NULL OR "erasure_deferred_at" IS NOT NULL)));
--> statement-breakpoint
ALTER TABLE "product_feedback_images" ALTER COLUMN "storage_key" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "product_feedback_images" ALTER COLUMN "bucket" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "product_feedback_images" DROP COLUMN IF EXISTS "file_id";
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" DROP CONSTRAINT IF EXISTS "annotation_viewpoints_snapshot_complete";
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" DROP COLUMN IF EXISTS "snapshot_file_id";
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" ADD CONSTRAINT "annotation_viewpoints_snapshot_complete"
  CHECK (("snapshot_key" IS NULL) = ("snapshot_type" IS NULL)
     AND ("snapshot_key" IS NULL) = ("snapshot_bytes" IS NULL)
     AND ("snapshot_key" IS NULL OR "bucket" IS NOT NULL));
--> statement-breakpoint
ALTER TABLE "annotation_photos" DROP CONSTRAINT IF EXISTS "annotation_photos_thumbnail_complete";
--> statement-breakpoint
ALTER TABLE "annotation_photos"
  DROP COLUMN IF EXISTS "thumbnail_file_id",
  DROP COLUMN IF EXISTS "file_id";
--> statement-breakpoint
ALTER TABLE "annotation_photos" ADD CONSTRAINT "annotation_photos_thumbnail_complete"
  CHECK (("thumbnail_key" IS NULL) = ("thumbnail_content_type" IS NULL) AND ("thumbnail_key" IS NULL) = ("thumbnail_bytes" IS NULL));
--> statement-breakpoint
ALTER TABLE "annotation_photos" ALTER COLUMN "storage_key" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "annotation_photos" ALTER COLUMN "bucket" SET NOT NULL;
