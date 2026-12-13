-- Project topics (Themen): the matters a project's mail is about, each one
-- something that can be agreed („Träger DG – Lastannahme“), with a one-sentence
-- definition and plan numbers or building parts as tags (KAN-34 step 3,
-- docs/user-guides/inbound-mail.md#themen).
--
-- * A topic is set by a person; no model proposes or assigns one yet.
-- * `mail_thread_topics` puts a whole mail thread (Verlauf) under a topic:
--   every mail of the thread, the later ones included, counts as the topic's.
-- * `mail_entry_topics` puts one mail (Fassung) under a topic, beside its
--   thread's: a mail may belong to several topics.
-- * Merging moves the links of one topic onto another and deletes it;
--   splitting moves chosen links onto a new topic. Both run in one transaction.
-- * Every link names the topic, the thread or mail, and the project they share:
--   a link cannot reach across projects or tenants.
CREATE TABLE IF NOT EXISTS "project_topics" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "name" text NOT NULL,
  "definition" text,
  "tags" text[] DEFAULT '{}'::text[] NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT project_topics_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_topics_project_key UNIQUE ("id", "project_id", "organization_id"),
  CONSTRAINT project_topics_name_length CHECK (char_length(btrim("name")) BETWEEN 1 AND 120),
  CONSTRAINT project_topics_definition_length CHECK ("definition" IS NULL OR char_length("definition") BETWEEN 1 AND 300),
  CONSTRAINT project_topics_tags_bound CHECK (cardinality("tags") <= 20)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_project_topics_name" ON "project_topics" ("organization_id", "project_id", lower("name"));
--> statement-breakpoint
SELECT secure_table('project_topics', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mail_thread_topics" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "topic_id" uuid NOT NULL,
  "thread_id" uuid NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mail_thread_topics_topic_fk
    FOREIGN KEY ("topic_id", "project_id", "organization_id")
    REFERENCES "project_topics"("id", "project_id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT mail_thread_topics_thread_fk
    FOREIGN KEY ("thread_id", "project_id", "organization_id")
    REFERENCES "mail_threads"("id", "project_id", "organization_id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_mail_thread_topics_link" ON "mail_thread_topics" ("topic_id", "thread_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_mail_thread_topics_thread" ON "mail_thread_topics" ("thread_id");
--> statement-breakpoint
SELECT secure_table('mail_thread_topics', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mail_entry_topics" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "topic_id" uuid NOT NULL,
  "entry_id" uuid NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mail_entry_topics_topic_fk
    FOREIGN KEY ("topic_id", "project_id", "organization_id")
    REFERENCES "project_topics"("id", "project_id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT mail_entry_topics_entry_fk
    FOREIGN KEY ("entry_id", "project_id", "organization_id")
    REFERENCES "mail_thread_entries"("id", "project_id", "organization_id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_mail_entry_topics_link" ON "mail_entry_topics" ("topic_id", "entry_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_mail_entry_topics_entry" ON "mail_entry_topics" ("entry_id");
--> statement-breakpoint
SELECT secure_table('mail_entry_topics', 'organization_id = current_org()');
