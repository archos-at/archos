-- 0362: a person's own connectors to MCP servers (ADR-0232).
--
-- `connectors` is an address somebody added. With an owner only that person
-- sees it; without one the office offers it to every member. `connector_accounts`
-- is one person's side of it: their sign-in, the tools their account sees and
-- how each may be used. The sign-in is ciphertext, its key held outside this
-- database (`bff/connectors/sealed.ts`).
--
-- `connector_chat_switches` holds the chats a person switched a connector off
-- in; a chat without a row uses it.
--
-- `connectors_used_at` marks a chat that read from a connector. The other
-- service says nothing about who else may read a page, so the chat is held to
-- its owner as one that read their own shelf (0265).
--
-- Locks: ADD COLUMN without a default takes ACCESS EXCLUSIVE on `conversations`
-- for the catalogue change alone; no row is rewritten. The key on
-- `conversations` takes SHARE ROW EXCLUSIVE until the commit, so writes there
-- wait and reads do not. The new tables are empty.
CREATE TABLE IF NOT EXISTS "connectors" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "owner_user_id" text,
  "name" text NOT NULL,
  "url" text NOT NULL,
  "sign_in" text NOT NULL,
  "client_id" text,
  "sealed_client_secret" text,
  "confirmed_by" text NOT NULL,
  "confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT connectors_sign_in_known CHECK ("sign_in" IN ('automatic', 'key')),
  CONSTRAINT connectors_name_length CHECK (char_length(btrim("name")) BETWEEN 1 AND 80),
  CONSTRAINT connectors_url_length CHECK (char_length("url") BETWEEN 1 AND 2000),
  CONSTRAINT connectors_secret_needs_client CHECK ("sealed_client_secret" IS NULL OR "client_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_connectors_owner_url"
  ON "connectors" ("organization_id", "owner_user_id", "url") NULLS NOT DISTINCT;
--> statement-breakpoint
SELECT secure_table('connectors', 'organization_id = current_org() AND (owner_user_id IS NULL OR owner_user_id = current_user_id())');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "connector_accounts" (
  "connector_id" uuid NOT NULL,
  "user_id" text NOT NULL,
  "organization_id" text NOT NULL,
  "status" text DEFAULT 'signed_out' NOT NULL,
  "sealed_sign_in" text,
  "renewing_until" timestamp with time zone,
  "sealed_pending" text,
  "pending_state_hash" text,
  "pending_until" timestamp with time zone,
  "tools" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "tools_read_at" timestamp with time zone,
  "tools_tried_at" timestamp with time zone,
  "settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT connector_accounts_pk PRIMARY KEY ("connector_id", "user_id"),
  CONSTRAINT connector_accounts_connector_fk
    FOREIGN KEY ("connector_id") REFERENCES "connectors"("id") ON DELETE CASCADE,
  CONSTRAINT connector_accounts_status_known CHECK ("status" IN ('signed_in', 'signed_out', 'expired')),
  CONSTRAINT connector_accounts_tools_list CHECK (jsonb_typeof("tools") = 'array'),
  CONSTRAINT connector_accounts_settings_object CHECK (jsonb_typeof("settings") = 'object'),
  CONSTRAINT connector_accounts_pending_complete CHECK (num_nonnulls("pending_state_hash", "pending_until") IN (0, 2) AND ("sealed_pending" IS NULL OR "pending_state_hash" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_connector_accounts_person" ON "connector_accounts" ("organization_id", "user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_connector_accounts_pending"
  ON "connector_accounts" ("pending_state_hash") WHERE "pending_state_hash" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('connector_accounts', 'organization_id = current_org() AND user_id = current_user_id()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "connector_icons" (
  "connector_id" uuid PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "image" bytea,
  "type" text,
  "version" text,
  "named_by_server" boolean DEFAULT false NOT NULL,
  "looked_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT connector_icons_connector_fk
    FOREIGN KEY ("connector_id") REFERENCES "connectors"("id") ON DELETE CASCADE,
  CONSTRAINT connector_icons_complete CHECK (num_nonnulls("image", "type", "version") IN (0, 3)),
  CONSTRAINT connector_icons_small CHECK (octet_length("image") <= 262144)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_connector_icons_organization" ON "connector_icons" ("organization_id");
--> statement-breakpoint
SELECT secure_table('connector_icons', 'organization_id = current_org() AND EXISTS (SELECT 1 FROM connectors WHERE connectors.id = connector_id)');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "connector_chat_switches" (
  "conversation_id" text NOT NULL,
  "connector_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT connector_chat_switches_pk PRIMARY KEY ("conversation_id", "connector_id", "user_id"),
  CONSTRAINT connector_chat_switches_conversation_fk
    FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE,
  CONSTRAINT connector_chat_switches_connector_fk
    FOREIGN KEY ("connector_id") REFERENCES "connectors"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_connector_chat_switches_connector" ON "connector_chat_switches" ("connector_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_connector_chat_switches_organization" ON "connector_chat_switches" ("organization_id", "user_id");
--> statement-breakpoint
SELECT secure_table('connector_chat_switches', 'organization_id = current_org() AND user_id = current_user_id()');
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "connectors_used_at" timestamp with time zone;
