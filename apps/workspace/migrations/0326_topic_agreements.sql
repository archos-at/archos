-- Topic agreements: the agreed state of a project topic, quoted from one mail
-- (KAN-34, docs/user-guides/inbound-mail.md#vereinbarter-stand).
--
-- * A person marks a passage of a mail's own text; the quote and the mail are
--   kept. No model proposes one yet.
-- * Marked is a proposal; any project writer confirms it, and only then does it
--   count as agreed. The latest confirmed one by the mail's send date is the
--   topic's current state; the earlier ones stay as its history.
-- * Revoking keeps the row: a proposal by any writer, a confirmed one only by
--   the project lead (project:manage).
-- * The row outlives its mail: the mail's date, writer, heading and folder are
--   kept on it, and `entry_id` goes null when the mail is deleted.
-- * A merged topic hands its agreements on; a topic holding an agreed state is
--   not deleted (the service locks the topic and checks in one transaction).
CREATE TABLE IF NOT EXISTS "topic_agreements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "topic_id" uuid NOT NULL,
  "entry_id" uuid,
  "mail_sent_at" timestamp with time zone NOT NULL,
  "mail_heading" text NOT NULL,
  "mail_sender" text,
  "mail_folder_id" uuid,
  "quote" text NOT NULL,
  "marked_by" text NOT NULL,
  "marked_at" timestamp with time zone DEFAULT now() NOT NULL,
  "confirmed_by" text,
  "confirmed_at" timestamp with time zone,
  "revoked_by" text,
  "revoked_at" timestamp with time zone,
  "revoke_reason" text,
  CONSTRAINT topic_agreements_topic_fk
    FOREIGN KEY ("topic_id", "project_id", "organization_id")
    REFERENCES "project_topics"("id", "project_id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT topic_agreements_entry_fk
    FOREIGN KEY ("entry_id", "project_id", "organization_id")
    REFERENCES "mail_thread_entries"("id", "project_id", "organization_id") ON DELETE SET NULL ("entry_id"),
  CONSTRAINT topic_agreements_quote_length CHECK (char_length(btrim("quote")) BETWEEN 1 AND 2000),
  CONSTRAINT topic_agreements_confirmed_pair CHECK (("confirmed_by" IS NULL) = ("confirmed_at" IS NULL)),
  CONSTRAINT topic_agreements_revoked_pair CHECK (("revoked_by" IS NULL) = ("revoked_at" IS NULL)),
  CONSTRAINT topic_agreements_reason_length CHECK ("revoke_reason" IS NULL OR char_length("revoke_reason") BETWEEN 1 AND 300)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_topic_agreements_topic" ON "topic_agreements" ("topic_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_topic_agreements_entry" ON "topic_agreements" ("entry_id");
--> statement-breakpoint
SELECT secure_table('topic_agreements', 'organization_id = current_org()');
