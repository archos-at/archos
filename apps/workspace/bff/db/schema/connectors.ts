import { boolean, index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import type { ConnectorAccountStatus, ConnectorSignIn, ConnectorTool, ToolSettings } from '@/lib/connectors/vocabulary'
import { bytea } from './bytea'
import { conversations } from './conversations'

export const connectors = pgTable(
  'connectors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    ownerUserId: text('owner_user_id'),
    name: text('name').notNull(),
    url: text('url').notNull(),
    signIn: text('sign_in').$type<ConnectorSignIn>().notNull(),
    clientId: text('client_id'),
    sealedClientSecret: text('sealed_client_secret'),
    confirmedBy: text('confirmed_by').notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    ownerUrl: uniqueIndex('uniq_connectors_owner_url').on(table.organizationId, table.ownerUserId, table.url),
  })
)

export const connectorAccounts = pgTable(
  'connector_accounts',
  {
    connectorId: uuid('connector_id')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    organizationId: text('organization_id').notNull(),
    status: text('status').$type<ConnectorAccountStatus>().notNull().default('signed_out'),
    sealedSignIn: text('sealed_sign_in'),
    renewingUntil: timestamp('renewing_until', { withTimezone: true }),
    sealedPending: text('sealed_pending'),
    pendingStateHash: text('pending_state_hash'),
    pendingUntil: timestamp('pending_until', { withTimezone: true }),
    tools: jsonb('tools').$type<ConnectorTool[]>().notNull().default([]),
    instructions: text('instructions'),
    toolsReadAt: timestamp('tools_read_at', { withTimezone: true }),
    toolsTriedAt: timestamp('tools_tried_at', { withTimezone: true }),
    settings: jsonb('settings').$type<ToolSettings>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ name: 'connector_accounts_pk', columns: [table.connectorId, table.userId] }),
    personIdx: index('idx_connector_accounts_person').on(table.organizationId, table.userId),
    pending: uniqueIndex('uniq_connector_accounts_pending')
      .on(table.pendingStateHash)
      .where(sql`${table.pendingStateHash} IS NOT NULL`),
  })
)

export const connectorIcons = pgTable(
  'connector_icons',
  {
    connectorId: uuid('connector_id')
      .primaryKey()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').notNull(),
    image: bytea('image'),
    type: text('type'),
    version: text('version'),
    namedByServer: boolean('named_by_server').notNull().default(false),
    lookedAt: timestamp('looked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    organizationIdx: index('idx_connector_icons_organization').on(table.organizationId),
  })
)

export const connectorChatSwitches = pgTable(
  'connector_chat_switches',
  {
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    connectorId: uuid('connector_id')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({
      name: 'connector_chat_switches_pk',
      columns: [table.conversationId, table.connectorId, table.userId],
    }),
    connectorIdx: index('idx_connector_chat_switches_connector').on(table.connectorId),
    organizationIdx: index('idx_connector_chat_switches_organization').on(table.organizationId, table.userId),
  })
)

export type ConnectorRow = typeof connectors.$inferSelect
export type NewConnectorRow = typeof connectors.$inferInsert
export type ConnectorAccountRow = typeof connectorAccounts.$inferSelect
