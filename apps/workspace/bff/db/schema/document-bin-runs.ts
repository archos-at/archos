import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { DocumentBinRefusal, DocumentBinRunScope, DocumentBinRunStatus, FolderBinRefusal } from '@/lib/projects/document-bin-runs/types'

export const documentBinRuns = pgTable(
  'document_bin_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    scope: text('scope').$type<DocumentBinRunScope>().notNull(),
    projectId: uuid('project_id'),
    requestedBy: text('requested_by').notNull(),
    status: text('status').$type<DocumentBinRunStatus>().notNull(),
    documentIds: jsonb('document_ids').$type<string[]>().notNull().default([]),
    cursor: integer('cursor').notNull().default(0),
    binnedIds: jsonb('binned_ids').$type<string[]>().notNull().default([]),
    refusals: jsonb('refusals').$type<DocumentBinRefusal[]>().notNull().default([]),
    restoredIds: jsonb('restored_ids').$type<string[]>().notNull().default([]),
    restoreFailures: jsonb('restore_failures').$type<DocumentBinRefusal[]>().notNull().default([]),
    folderIds: jsonb('folder_ids').$type<string[]>().notNull().default([]),
    binnedFolderIds: jsonb('binned_folder_ids').$type<string[]>().notNull().default([]),
    folderRefusals: jsonb('folder_refusals').$type<FolderBinRefusal[]>().notNull().default([]),
    restoredFolderIds: jsonb('restored_folder_ids').$type<string[]>().notNull().default([]),
    folderRestoreFailures: jsonb('folder_restore_failures').$type<FolderBinRefusal[]>().notNull().default([]),
    purgeAfter: timestamp('purge_after', { withTimezone: true }),
    jobId: uuid('job_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [index('document_bin_runs_requester_recent_idx').on(table.organizationId, table.requestedBy, table.createdAt.desc())]
)

export type DocumentBinRun = typeof documentBinRuns.$inferSelect
