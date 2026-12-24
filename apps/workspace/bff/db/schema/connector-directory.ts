import { boolean, customType, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import type { ListedIcon } from '@/lib/connectors/directory/listing'
import type { ConnectorSignIn } from '@/lib/connectors/vocabulary'
import { bytea } from './bytea'

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' })

export const connectorDirectoryEntries = pgTable(
  'connector_directory_entries',
  {
    id: text('id').primaryKey(),
    publisherProven: boolean('publisher_proven').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    domain: text('domain').notNull(),
    label: text('label').notNull(),
    url: text('url').notNull(),
    signIn: text('sign_in').$type<ConnectorSignIn>().notNull(),
    websiteUrl: text('website_url'),
    icons: jsonb('icons').$type<ListedIcon[]>().notNull().default([]),
    orderInDomain: text('order_in_domain').notNull(),
    words: tsvector('words').notNull(),
    popularity: integer('popularity'),
  },
  (table) => ({
    wordsIdx: index('idx_connector_directory_entries_words').using('gin', table.words),
    labelIdx: index('idx_connector_directory_entries_label').on(table.label),
    domainIdx: index('idx_connector_directory_entries_domain').on(table.domain),
    popularityIdx: index('idx_connector_directory_entries_popularity')
      .on(table.popularity, table.id)
      .where(sql`${table.popularity} IS NOT NULL`),
  })
)

export const connectorDirectoryIcons = pgTable(
  'connector_directory_icons',
  {
    entryId: text('entry_id')
      .notNull()
      .references(() => connectorDirectoryEntries.id, { onDelete: 'cascade' }),
    domain: text('domain').notNull(),
    image: bytea('image'),
    type: text('type'),
    version: text('version'),
    namedByServer: boolean('named_by_server').notNull().default(false),
    lookedAt: timestamp('looked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ pk: primaryKey({ name: 'connector_directory_icons_pk', columns: [table.entryId, table.domain] }) })
)

export const connectorDirectoryReading = pgTable('connector_directory_reading', {
  id: smallint('id').primaryKey().default(1),
  cursor: text('cursor'),
  passStartedAt: timestamp('pass_started_at', { withTimezone: true }),
  passFinishedAt: timestamp('pass_finished_at', { withTimezone: true }),
  changesReadUntil: timestamp('changes_read_until', { withTimezone: true }),
  listingRules: smallint('listing_rules'),
  rankingTriedAt: timestamp('ranking_tried_at', { withTimezone: true }),
  rankingReadAt: timestamp('ranking_read_at', { withTimezone: true }),
})

export type ConnectorDirectoryEntryRow = typeof connectorDirectoryEntries.$inferSelect
export type ConnectorDirectoryReadingRow = typeof connectorDirectoryReading.$inferSelect
