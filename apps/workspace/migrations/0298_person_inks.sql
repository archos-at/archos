-- A person's ink is stored, not hashed (ADR-0211).
--
-- Each person of an organization, an office member's WorkOS id or a guest's
-- `guest_<uuid>`, gets one of eight inks once: the least-used in the
-- organization at that moment, ties to the lowest index. The ink never
-- changes, so the runtime roles may not update a row. Past eight people two
-- share an ink.
--
-- Nothing is backfilled here: the office's members live in WorkOS, not in this
-- database. The first read of an office's directory after this migration
-- assigns its members in the order they joined (`bff/person-inks`), and the
-- guests of 0297 ship in the same release, so none exists yet.
CREATE TABLE IF NOT EXISTS "person_inks" (
  "organization_id" text NOT NULL,
  "person_id" text NOT NULL,
  "ink" smallint NOT NULL,
  "assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT person_inks_pkey PRIMARY KEY ("organization_id", "person_id"),
  CONSTRAINT person_inks_ink_known CHECK ("ink" BETWEEN 0 AND 7),
  CONSTRAINT person_inks_person_bounded CHECK (char_length("person_id") BETWEEN 1 AND 128)
);
--> statement-breakpoint
SELECT secure_table('person_inks', 'organization_id = current_org()');
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format('REVOKE UPDATE ON person_inks FROM %I, %I', rls_role('rw'), rls_role('platform'));
END $$;
