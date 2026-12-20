import { sql } from 'drizzle-orm'
import { check, foreignKey, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { documents } from './documents'
import { reviewGuests } from './drawing-reviews'

/** One guest's way into one document's review (ADR-0214). The token itself is never stored. */
export const reviewGuestLinks = pgTable(
  'review_guest_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    guestId: text('guest_id').notNull(),
    documentId: uuid('document_id').notNull(),
    tokenSelector: text('token_selector').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedBy: text('revoked_by'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (table) => ({
    guestFk: foreignKey({
      name: 'review_guest_links_guest_fk',
      columns: [table.guestId, table.organizationId],
      foreignColumns: [reviewGuests.id, reviewGuests.organizationId],
    }).onDelete('cascade'),
    documentFk: foreignKey({
      name: 'review_guest_links_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    selectorShape: check('review_guest_links_selector_shape', sql`${table.tokenSelector} ~ '^[A-Za-z0-9_-]{22}$'`),
    hashShape: check('review_guest_links_hash_shape', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
    expiresAfterCreated: check('review_guest_links_expires_after_created', sql`${table.expiresAt} > ${table.createdAt}`),
    revokingComplete: check(
      'review_guest_links_revoking_complete',
      sql`(${table.revokedBy} IS NULL) = (${table.revokedAt} IS NULL)`
    ),
    selectorUniq: uniqueIndex('uniq_review_guest_links_selector').on(table.tokenSelector),
    documentIdx: index('idx_review_guest_links_document').on(table.organizationId, table.documentId),
    guestIdx: index('idx_review_guest_links_guest').on(table.organizationId, table.guestId),
  })
)
export type ReviewGuestLinkRow = typeof reviewGuestLinks.$inferSelect
