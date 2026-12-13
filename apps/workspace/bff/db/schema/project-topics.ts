import { sql } from 'drizzle-orm'
import { check, foreignKey, index, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { mailThreadEntries, mailThreads } from './mail-thread'
import { projects } from './projects'

export const projectTopics = pgTable(
  'project_topics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    name: text('name').notNull(),
    definition: text('definition'),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    projectFk: foreignKey({
      name: 'project_topics_project_fk',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    projectKey: unique('project_topics_project_key').on(table.id, table.projectId, table.organizationId),
    nameUnique: uniqueIndex('uniq_project_topics_name').on(table.organizationId, table.projectId, sql`lower(${table.name})`),
    nameLength: check('project_topics_name_length', sql`char_length(btrim(${table.name})) BETWEEN 1 AND 120`),
    definitionLength: check('project_topics_definition_length', sql`${table.definition} IS NULL OR char_length(${table.definition}) BETWEEN 1 AND 300`),
    tagsBound: check('project_topics_tags_bound', sql`cardinality(${table.tags}) <= 20`),
  })
)

export const mailThreadTopics = pgTable(
  'mail_thread_topics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    topicId: uuid('topic_id').notNull(),
    threadId: uuid('thread_id').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    topicFk: foreignKey({
      name: 'mail_thread_topics_topic_fk',
      columns: [table.topicId, table.projectId, table.organizationId],
      foreignColumns: [projectTopics.id, projectTopics.projectId, projectTopics.organizationId],
    }).onDelete('cascade'),
    threadFk: foreignKey({
      name: 'mail_thread_topics_thread_fk',
      columns: [table.threadId, table.projectId, table.organizationId],
      foreignColumns: [mailThreads.id, mailThreads.projectId, mailThreads.organizationId],
    }).onDelete('cascade'),
    linkUnique: uniqueIndex('uniq_mail_thread_topics_link').on(table.topicId, table.threadId),
    threadIdx: index('idx_mail_thread_topics_thread').on(table.threadId),
  })
)

export const mailEntryTopics = pgTable(
  'mail_entry_topics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    topicId: uuid('topic_id').notNull(),
    entryId: uuid('entry_id').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    topicFk: foreignKey({
      name: 'mail_entry_topics_topic_fk',
      columns: [table.topicId, table.projectId, table.organizationId],
      foreignColumns: [projectTopics.id, projectTopics.projectId, projectTopics.organizationId],
    }).onDelete('cascade'),
    entryFk: foreignKey({
      name: 'mail_entry_topics_entry_fk',
      columns: [table.entryId, table.projectId, table.organizationId],
      foreignColumns: [mailThreadEntries.id, mailThreadEntries.projectId, mailThreadEntries.organizationId],
    }).onDelete('cascade'),
    linkUnique: uniqueIndex('uniq_mail_entry_topics_link').on(table.topicId, table.entryId),
    entryIdx: index('idx_mail_entry_topics_entry').on(table.entryId),
  })
)

export const topicAgreements = pgTable(
  'topic_agreements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    topicId: uuid('topic_id').notNull(),
    entryId: uuid('entry_id').notNull(),
    quote: text('quote').notNull(),
    markedBy: text('marked_by').notNull(),
    markedAt: timestamp('marked_at', { withTimezone: true }).notNull().defaultNow(),
    confirmedBy: text('confirmed_by'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    revokedBy: text('revoked_by'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: text('revoke_reason'),
  },
  (table) => ({
    topicFk: foreignKey({
      name: 'topic_agreements_topic_fk',
      columns: [table.topicId, table.projectId, table.organizationId],
      foreignColumns: [projectTopics.id, projectTopics.projectId, projectTopics.organizationId],
    }).onDelete('cascade'),
    entryFk: foreignKey({
      name: 'topic_agreements_entry_fk',
      columns: [table.entryId, table.projectId, table.organizationId],
      foreignColumns: [mailThreadEntries.id, mailThreadEntries.projectId, mailThreadEntries.organizationId],
    }).onDelete('cascade'),
    quoteLength: check('topic_agreements_quote_length', sql`char_length(btrim(${table.quote})) BETWEEN 1 AND 2000`),
    confirmedPair: check('topic_agreements_confirmed_pair', sql`(${table.confirmedBy} IS NULL) = (${table.confirmedAt} IS NULL)`),
    revokedPair: check('topic_agreements_revoked_pair', sql`(${table.revokedBy} IS NULL) = (${table.revokedAt} IS NULL)`),
    reasonLength: check('topic_agreements_reason_length', sql`${table.revokeReason} IS NULL OR char_length(${table.revokeReason}) BETWEEN 1 AND 300`),
    topicIdx: index('idx_topic_agreements_topic').on(table.topicId),
    entryIdx: index('idx_topic_agreements_entry').on(table.entryId),
  })
)

export type ProjectTopicRow = typeof projectTopics.$inferSelect
export type MailThreadTopicRow = typeof mailThreadTopics.$inferSelect
export type MailEntryTopicRow = typeof mailEntryTopics.$inferSelect
export type TopicAgreementRow = typeof topicAgreements.$inferSelect
