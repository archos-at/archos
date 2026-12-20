import { bigint, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

export const uploadLinkStagings = pgTable(
  'upload_link_stagings',
  {
    fileId: uuid('file_id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    stagedAt: timestamp('staged_at', { withTimezone: true }),
    filedAt: timestamp('filed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('upload_link_stagings_expires_at_idx').on(table.expiresAt)],
)

export type UploadLinkStaging = typeof uploadLinkStagings.$inferSelect
export type NewUploadLinkStaging = typeof uploadLinkStagings.$inferInsert
