import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { MAX_ISSUE_BODY, PROJECT_ISSUE_STATUSES, type ProjectIssueStatus } from '@/lib/project-issues/vocabulary'
import type { HandedAnswer } from '@/lib/project-issues/wire'
import { conversations } from './conversations'
import { messages } from './messages'
import { projects } from './projects'

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '))

/** An issue on no page of a document: handed over from an answer in a project's chat (ADR-0228). */
export const projectIssues = pgTable(
  'project_issues',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    number: integer('number').notNull(),
    body: text('body').notNull(),
    status: text('status').$type<ProjectIssueStatus>().notNull().default('open'),
    assigneeUserId: text('assignee_user_id'),
    dueOn: date('due_on', { mode: 'string' }),
    conversationId: text('conversation_id'),
    answerMessageId: uuid('answer_message_id'),
    answer: jsonb('answer').$type<HandedAnswer>(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    closedBy: text('closed_by'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => ({
    projectFk: foreignKey({
      name: 'project_issues_project_fk',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    conversationFk: foreignKey({
      name: 'project_issues_conversation_fk',
      columns: [table.conversationId],
      foreignColumns: [conversations.id],
    }).onDelete('set null'),
    answerMessageFk: foreignKey({
      name: 'project_issues_answer_message_fk',
      columns: [table.answerMessageId],
      foreignColumns: [messages.id],
    }).onDelete('set null'),
    numberUniq: uniqueIndex('uniq_project_issues_number').on(table.projectId, table.number),
    listIdx: index('idx_project_issues_list').on(table.organizationId, table.projectId, table.status),
    conversationIdx: index('idx_project_issues_conversation').on(table.conversationId),
    answerMessageIdx: index('idx_project_issues_answer_message').on(table.answerMessageId),
    dueIdx: index('idx_project_issues_due')
      .on(table.dueOn)
      .where(sql`${table.status} = 'open' AND ${table.assigneeUserId} IS NOT NULL AND ${table.dueOn} IS NOT NULL`),
    numberPositive: check('project_issues_number_positive', sql`${table.number} >= 1`),
    statusKnown: check('project_issues_status_known', sql`${table.status} IN (${list(PROJECT_ISSUE_STATUSES)})`),
    bodyLength: check(
      'project_issues_body_length',
      sql`char_length(btrim(${table.body})) BETWEEN 1 AND ${sql.raw(String(MAX_ISSUE_BODY))}`
    ),
    answerShape: check('project_issues_answer_shape', sql`${table.answer} IS NULL OR jsonb_typeof(${table.answer}) = 'object'`),
    closingComplete: check(
      'project_issues_closing_complete',
      sql`(${table.status} = 'open') = (${table.closedBy} IS NULL) AND (${table.closedBy} IS NULL) = (${table.closedAt} IS NULL)`
    ),
  })
)

export type ProjectIssueRow = typeof projectIssues.$inferSelect

export const projectIssueReplies = pgTable(
  'project_issue_replies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    issueId: uuid('issue_id').notNull(),
    body: text('body').notNull(),
    createdBy: text('created_by').notNull(),
    byAgent: boolean('by_agent').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    issueFk: foreignKey({
      name: 'project_issue_replies_issue_fk',
      columns: [table.issueId],
      foreignColumns: [projectIssues.id],
    }).onDelete('cascade'),
    issueIdx: index('idx_project_issue_replies_issue').on(table.issueId, table.createdAt),
    organizationIdx: index('idx_project_issue_replies_organization_id').on(table.organizationId),
    bodyLength: check(
      'project_issue_replies_body_length',
      sql`char_length(btrim(${table.body})) BETWEEN 1 AND ${sql.raw(String(MAX_ISSUE_BODY))}`
    ),
  })
)

export type ProjectIssueReplyRow = typeof projectIssueReplies.$inferSelect
