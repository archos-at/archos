import { sql } from 'drizzle-orm'
import { boolean, check, foreignKey, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { MarkMention } from '@/lib/annotations/types'
import { MAX_ISSUE_BODY } from '@/lib/project-issues/vocabulary'
import { bcfImports } from './bcf-imports'
import { documentAnnotations } from './document-annotations'
import { projectIssues } from './project-issues'

export const projectIssueReplies = pgTable(
  'project_issue_replies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    issueId: uuid('issue_id'),
    annotationId: uuid('annotation_id'),
    body: text('body').notNull(),
    createdBy: text('created_by').notNull(),
    byAgent: boolean('by_agent').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    mentions: jsonb('mentions').$type<MarkMention[]>().notNull().default([]),
    addressesAgent: boolean('addresses_agent').notNull().default(false),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    sourceCommentGuid: uuid('source_comment_guid'),
    importId: uuid('import_id'),
    importedBy: text('imported_by'),
    sourceAuthor: text('source_author'),
    sourceDate: timestamp('source_date', { withTimezone: true }),
  },
  (table) => ({
    issueFk: foreignKey({
      name: 'project_issue_replies_issue_fk',
      columns: [table.issueId],
      foreignColumns: [projectIssues.id],
    }).onDelete('cascade'),
    annotationFk: foreignKey({
      name: 'project_issue_replies_annotation_fk',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('cascade'),
    importFk: foreignKey({ name: 'project_issue_replies_import_fk', columns: [table.importId], foreignColumns: [bcfImports.id] }),
    somewhere: check('project_issue_replies_somewhere', sql`${table.issueId} IS NOT NULL OR ${table.annotationId} IS NOT NULL`),
    annotationIdx: index('idx_project_issue_replies_annotation')
      .on(table.annotationId, table.createdAt)
      .where(sql`${table.annotationId} IS NOT NULL`),
    issueIdx: index('idx_project_issue_replies_issue').on(table.issueId, table.createdAt),
    organizationIdx: index('idx_project_issue_replies_organization_id').on(table.organizationId),
    bodyLength: check(
      'project_issue_replies_body_length',
      sql`char_length(btrim(${table.body})) BETWEEN 1 AND ${sql.raw(String(MAX_ISSUE_BODY))}`
    ),
  })
)

export type ProjectIssueReplyRow = Pick<
  typeof projectIssueReplies.$inferSelect,
  'id' | 'organizationId' | 'body' | 'createdBy' | 'byAgent' | 'createdAt'
> & { issueId: string }
