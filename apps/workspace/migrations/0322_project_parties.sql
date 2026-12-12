-- Project parties (Beteiligte): who the office mails with on a project, each
-- in one role, and the rules that say which sender belongs to which party
-- (KAN-34 step 2, docs/user-guides/inbound-mail.md#wer-ist-das).
--
-- * A party is an organisation or a person acting in one role on one project
--   („IB Keller“ as Tragwerksplanung). It is not a person of the Steckbrief
--   (`project_people`, ADR-0091): several people of IB Keller write as one
--   party, and a party's name is what a mail thread is named after.
-- * `role_key` names a role of the default list in code
--   (bff/project-parties/party-vocabulary.ts); `role_id` names a role the
--   office added in `party_roles`. Exactly one is set.
-- * `project_party_addresses` are the rules: an exact address, or a whole
--   domain. A rule belongs to one party, so one sender resolves to one party.
--   The service refuses a domain rule for a public mail domain (gmx.de, …);
--   the value is lowered on write.
-- * Which party a mail or a mail thread belongs to is derived from these rules
--   on every read and never stored: a corrected rule corrects the past too.
CREATE TABLE IF NOT EXISTS "party_roles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "label" text NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT party_roles_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT party_roles_label_length CHECK (char_length(btrim("label")) BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_party_roles_label" ON "party_roles" ("organization_id", lower("label"));
--> statement-breakpoint
SELECT secure_table('party_roles', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_parties" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "name" text NOT NULL,
  "role_key" text,
  "role_id" uuid,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT project_parties_project_fk
    FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_parties_role_fk
    FOREIGN KEY ("role_id", "organization_id") REFERENCES "party_roles"("id", "organization_id"),
  CONSTRAINT project_parties_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT project_parties_project_key UNIQUE ("id", "project_id", "organization_id"),
  CONSTRAINT project_parties_name_length CHECK (char_length(btrim("name")) BETWEEN 1 AND 120),
  CONSTRAINT project_parties_role_known CHECK (
    "role_key" IS NULL OR "role_key" IN (
      'client', 'structural', 'checking_engineer', 'building_services', 'building_physics_fire',
      'surveying', 'authority', 'contractor', 'internal'
    )
  ),
  CONSTRAINT project_parties_one_role CHECK (("role_key" IS NULL) <> ("role_id" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_project_parties_name" ON "project_parties" ("organization_id", "project_id", lower("name"));
--> statement-breakpoint
SELECT secure_table('project_parties', 'organization_id = current_org()');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_party_addresses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "project_id" uuid NOT NULL,
  "party_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "value" text NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  -- The party's own triple: a rule cannot name a party of another project or tenant.
  CONSTRAINT project_party_addresses_party_fk
    FOREIGN KEY ("party_id", "project_id", "organization_id")
    REFERENCES "project_parties"("id", "project_id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT project_party_addresses_kind_known CHECK ("kind" IN ('address', 'domain')),
  CONSTRAINT project_party_addresses_value_lowered CHECK (
    "value" = lower(btrim("value")) AND char_length("value") BETWEEN 3 AND 320
  )
);
--> statement-breakpoint
-- One party per address and per domain in a project.
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_project_party_addresses_value"
  ON "project_party_addresses" ("organization_id", "project_id", "kind", "value");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_party_addresses_party" ON "project_party_addresses" ("party_id");
--> statement-breakpoint
SELECT secure_table('project_party_addresses', 'organization_id = current_org()');
