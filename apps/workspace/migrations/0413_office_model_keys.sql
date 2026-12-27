-- 0413: the OpenRouter key we hold for each office. A model call made for an office runs on its own key,
-- so a leak, a runaway or a block at OpenRouter reaches that office alone, and it can be capped or shut there alone.
--
-- The key itself is in the secret store the office's own keys use; `openrouter_hash` is OpenRouter's handle for it.
-- One row per office: the primary key decides between two replicas that create one at the same moment.
-- Deleting a row makes the next call create a fresh key; the old one stays alive at OpenRouter until it is deleted there.
--
-- Locks: one new, empty table.
CREATE TABLE IF NOT EXISTS "office_model_keys" (
  "organization_id" text PRIMARY KEY NOT NULL,
  "id" uuid NOT NULL,
  "openrouter_hash" text NOT NULL,
  "secret_backend" text NOT NULL,
  "vault_object_id" text,
  "encrypted_key" text,
  "key_fingerprint" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT office_model_keys_secret_matches_backend CHECK (
    ("secret_backend" = 'workos-vault' AND "vault_object_id" IS NOT NULL AND "encrypted_key" IS NULL)
    OR ("secret_backend" = 'local-aes-gcm' AND "encrypted_key" IS NOT NULL AND "vault_object_id" IS NULL)
  )
);
--> statement-breakpoint
SELECT secure_table('office_model_keys', 'organization_id = current_org()');
