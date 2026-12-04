-- A guest comes into one sheet's review by a link, with no account (ADR-0211).
--
-- * `review_guest_links`: one link for one guest on one document. The token is
--   shown once when the link is made and never stored: the row keeps a random
--   selector to find it by and the SHA-256 of the whole token to check it. A
--   link ends at `expires_at`, or earlier when someone in the office revokes it;
--   `last_used_at` says when the guest last came in by it.
-- * `review_guest_link_organization(selector)`: the organization a selector
--   belongs to. A guest arrives with no session, so nothing names the tenant
--   before the link does; this answers that one column, past the policy, and
--   every further read runs under that organization with RLS on.
-- * `review_guests` gains a tenant key so a link's guest is held to the link's
--   organization by its foreign key.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'review_guests_tenant_key') THEN
    ALTER TABLE "review_guests" ADD CONSTRAINT review_guests_tenant_key UNIQUE ("id", "organization_id");
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "review_guest_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "guest_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "token_selector" text NOT NULL,
  "token_hash" text NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_by" text,
  "revoked_at" timestamp with time zone,
  "last_used_at" timestamp with time zone,
  CONSTRAINT review_guest_links_guest_fk
    FOREIGN KEY ("guest_id", "organization_id") REFERENCES "review_guests"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT review_guest_links_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT review_guest_links_selector_shape CHECK ("token_selector" ~ '^[A-Za-z0-9_-]{22}$'),
  CONSTRAINT review_guest_links_hash_shape CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT review_guest_links_expires_after_created CHECK ("expires_at" > "created_at"),
  CONSTRAINT review_guest_links_revoking_complete CHECK (("revoked_by" IS NULL) = ("revoked_at" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_review_guest_links_selector" ON "review_guest_links" ("token_selector");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_guest_links_document" ON "review_guest_links" ("organization_id", "document_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_review_guest_links_guest" ON "review_guest_links" ("organization_id", "guest_id");
--> statement-breakpoint
SELECT secure_table('review_guest_links', 'organization_id = current_org()');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION review_guest_link_organization(selector text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT l.organization_id FROM review_guest_links l WHERE l.token_selector = selector
$$;
--> statement-breakpoint
COMMENT ON FUNCTION review_guest_link_organization(text) IS
  'The organization of the guest link with this selector, or null (ADR-0211). Reads past the review_guest_links policy, and only that column.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION review_guest_link_organization(text) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION review_guest_link_organization(text) TO %I, %I', rls_role('rw'), rls_role('platform'));
END $$;
