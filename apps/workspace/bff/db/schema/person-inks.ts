import { sql } from 'drizzle-orm'
import { check, pgTable, primaryKey, smallint, text, timestamp } from 'drizzle-orm/pg-core'

/** A person's one ink in an organization (ADR-0211): assigned once, never updated. */
export const personInks = pgTable(
  'person_inks',
  {
    organizationId: text('organization_id').notNull(),
    /** An office member's WorkOS id, or a guest's `guest_<uuid>`. */
    personId: text('person_id').notNull(),
    ink: smallint('ink').notNull(),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ name: 'person_inks_pkey', columns: [table.organizationId, table.personId] }),
    inkKnown: check('person_inks_ink_known', sql`${table.ink} BETWEEN 0 AND 7`),
    personBounded: check('person_inks_person_bounded', sql`char_length(${table.personId}) BETWEEN 1 AND 128`),
  })
)
export type PersonInkRow = typeof personInks.$inferSelect
