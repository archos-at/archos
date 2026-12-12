-- The bytes that are not documents name a file of the file service (apps/files)
-- too: annotation photos and their small copies, the snapshot of a view, product
-- feedback images, a held mail's raw message, its read and its staged
-- attachments, a filed message's original, the parts of a mail archive being imported, and a
-- building model's index, its source and its text digest. After this the web
-- app holds no object store credentials.
--
-- Additive, like 0308: every `…_file_id` is NULL on a row written before the
-- switch until the switch's copy job has stored that row's object in the
-- service. The key and bucket columns stay until then and are no longer
-- written, so they lose NOT NULL, and each CHECK that spoke about a key speaks
-- about the bytes instead: held under a file id, or still under a key.
--
-- What the copy job owes beyond copying: a mail, a part or an import that ends
-- between this migration and the copy keeps its key on the row and its object
-- in the store, because the web app erases by file id only. The job erases
-- those objects by the keys that are left.
ALTER TABLE "annotation_photos"
  ADD COLUMN IF NOT EXISTS "file_id" uuid,
  ADD COLUMN IF NOT EXISTS "thumbnail_file_id" uuid;
--> statement-breakpoint
ALTER TABLE "annotation_photos" ALTER COLUMN "bucket" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "annotation_photos" ALTER COLUMN "storage_key" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "annotation_photos" DROP CONSTRAINT IF EXISTS "annotation_photos_thumbnail_complete";
--> statement-breakpoint
ALTER TABLE "annotation_photos" ADD CONSTRAINT "annotation_photos_thumbnail_complete"
  CHECK ((("thumbnail_file_id" IS NULL AND "thumbnail_key" IS NULL) = ("thumbnail_content_type" IS NULL))
     AND (("thumbnail_content_type" IS NULL) = ("thumbnail_bytes" IS NULL)));
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" ADD COLUMN IF NOT EXISTS "snapshot_file_id" uuid;
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" DROP CONSTRAINT IF EXISTS "annotation_viewpoints_snapshot_complete";
--> statement-breakpoint
ALTER TABLE "annotation_viewpoints" ADD CONSTRAINT "annotation_viewpoints_snapshot_complete"
  CHECK ((("snapshot_file_id" IS NULL AND "snapshot_key" IS NULL) = ("snapshot_type" IS NULL))
     AND (("snapshot_type" IS NULL) = ("snapshot_bytes" IS NULL))
     AND ("snapshot_key" IS NULL OR "bucket" IS NOT NULL));
--> statement-breakpoint
ALTER TABLE "product_feedback_images" ADD COLUMN IF NOT EXISTS "file_id" uuid;
--> statement-breakpoint
ALTER TABLE "product_feedback_images" ALTER COLUMN "bucket" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "product_feedback_images" ALTER COLUMN "storage_key" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "inbound_mails"
  ADD COLUMN IF NOT EXISTS "raw_file_id" uuid,
  ADD COLUMN IF NOT EXISTS "read_file_id" uuid;
--> statement-breakpoint
ALTER TABLE "inbound_mails" ALTER COLUMN "staging_bucket" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "inbound_mails" DROP CONSTRAINT IF EXISTS "inbound_mails_raw_while_received";
--> statement-breakpoint
ALTER TABLE "inbound_mails" ADD CONSTRAINT "inbound_mails_raw_while_received"
  CHECK ("status" <> 'received' OR "raw_file_id" IS NOT NULL OR "raw_storage_key" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "inbound_mails" DROP CONSTRAINT IF EXISTS "inbound_mails_ended_is_scrubbed";
--> statement-breakpoint
ALTER TABLE "inbound_mails" ADD CONSTRAINT "inbound_mails_ended_is_scrubbed"
  CHECK ("status" NOT IN ('settled', 'dropped') OR (
    "sender_address" IS NULL AND "sender_name" IS NULL AND "subject" IS NULL
    AND "base_subject" IS NULL AND "envelope_from" IS NULL
    AND "participants" = '[]'::jsonb AND "participant_domains" = '{}'::text[]
    AND "not_staged" = '[]'::jsonb
    AND ("raw_file_id" IS NULL OR "erasure_deferred_at" IS NOT NULL OR "original_move_pending_at" IS NOT NULL)
    AND ("read_file_id" IS NULL OR "erasure_deferred_at" IS NOT NULL)));
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD COLUMN IF NOT EXISTS "file_id" uuid;
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_message_has_no_object";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_message_has_no_object"
  CHECK ("kind" = 'attachment' OR ("file_id" IS NULL AND "storage_key" IS NULL AND "filename" IS NULL));
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_name_with_bytes";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_name_with_bytes"
  CHECK ("file_id" IS NOT NULL OR "storage_key" IS NOT NULL OR "filename" IS NULL);
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_bytes_while_open";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_bytes_while_open"
  CHECK ("kind" = 'message' OR "state" NOT IN ('waiting', 'filing') OR "file_id" IS NOT NULL OR "storage_key" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_no_bytes_when_filed";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_no_bytes_when_filed"
  CHECK ("state" <> 'filed' OR "file_id" IS NULL OR "erasure_deferred_at" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" DROP CONSTRAINT IF EXISTS "inbound_mail_parts_suggestion_with_bytes";
--> statement-breakpoint
ALTER TABLE "inbound_mail_parts" ADD CONSTRAINT "inbound_mail_parts_suggestion_with_bytes"
  CHECK ("suggestion" IS NULL OR (jsonb_typeof("suggestion") = 'object'
     AND ("file_id" IS NOT NULL OR "storage_key" IS NOT NULL OR ("kind" = 'message' AND "state" <> 'filed'))));
--> statement-breakpoint
DROP INDEX IF EXISTS "inbound_mail_parts_ended_bytes_idx";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbound_mail_parts_ended_bytes_idx"
  ON "inbound_mail_parts" ("ended_at") WHERE "file_id" IS NOT NULL AND "state" IN ('dismissed', 'expired');
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" ADD COLUMN IF NOT EXISTS "original_file_id" uuid;
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" DROP CONSTRAINT IF EXISTS "mail_thread_entries_archive_has_no_original";
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" ADD CONSTRAINT "mail_thread_entries_archive_has_no_original"
  CHECK (("source" = 'archive') <= ("original_file_id" IS NULL AND "original_storage_key" IS NULL));
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" DROP CONSTRAINT IF EXISTS "mail_thread_entries_original_together";
--> statement-breakpoint
ALTER TABLE "mail_thread_entries" ADD CONSTRAINT "mail_thread_entries_original_together"
  CHECK (("original_storage_key" IS NULL) = ("original_bucket" IS NULL)
     AND ("original_file_id" IS NULL AND "original_storage_key" IS NULL) = ("original_sha256" IS NULL)
     AND ("original_sha256" IS NULL) = ("original_bytes" IS NULL)
     AND ("original_sha256" IS NULL) = ("original_scan_status" IS NULL));
--> statement-breakpoint
-- An archive is kept as the parts it was sent in, one file each: a request body
-- above the app's body limit is cut short, and the service refuses a file above
-- FILES_MAX_BYTES, so an archive of 25 GB is never one body or one file.
ALTER TABLE "mail_imports" ADD COLUMN IF NOT EXISTS "part_file_ids" uuid[] NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE "mail_imports" ALTER COLUMN "staging_bucket" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "mail_imports" ALTER COLUMN "staging_key" DROP NOT NULL;
--> statement-breakpoint
-- The digest is the text a model's document is read from: the document is
-- declared on `digest_file_id`, not on the IFC itself.
ALTER TABLE "bim_models"
  ADD COLUMN IF NOT EXISTS "index_file_id" uuid,
  ADD COLUMN IF NOT EXISTS "source_file_id" uuid,
  ADD COLUMN IF NOT EXISTS "digest_file_id" uuid;
