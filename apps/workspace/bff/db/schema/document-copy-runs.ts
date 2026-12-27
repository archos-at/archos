import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type {
  CopiedItem,
  CopyConflict,
  CopyItem,
  CopyRefusal,
  DocumentCopyRunScope,
  DocumentCopyRunStatus,
} from '@/lib/projects/document-copy-runs/types'

export const documentCopyRuns = pgTable(
  'document_copy_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    scope: text('scope').$type<DocumentCopyRunScope>().notNull(),
    projectId: uuid('project_id'),
    requestedBy: text('requested_by').notNull(),
    status: text('status').$type<DocumentCopyRunStatus>().notNull(),
    targetScope: text('target_scope').$type<DocumentCopyRunScope>(),
    targetProjectId: uuid('target_project_id'),
    targetFolderId: uuid('target_folder_id'),
    items: jsonb('items').$type<CopyItem[]>().notNull().default([]),
    cursor: integer('cursor').notNull().default(0),
    copied: jsonb('copied').$type<CopiedItem[]>().notNull().default([]),
    refusals: jsonb('refusals').$type<CopyRefusal[]>().notNull().default([]),
    conflicts: jsonb('conflicts').$type<CopyConflict[]>().notNull().default([]),
    skippedIds: jsonb('skipped_ids').$type<string[]>().notNull().default([]),
    removeCursor: integer('remove_cursor').notNull().default(0),
    removed: jsonb('removed').$type<string[]>().notNull().default([]),
    removeFailures: jsonb('remove_failures').$type<CopyRefusal[]>().notNull().default([]),
    jobId: uuid('job_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [index('document_copy_runs_requester_recent_idx').on(table.organizationId, table.requestedBy, table.createdAt.desc())]
)

export type DocumentCopyRun = typeof documentCopyRuns.$inferSelect
