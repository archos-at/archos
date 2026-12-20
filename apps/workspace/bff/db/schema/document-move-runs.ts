import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type {
  DocumentMoveRunScope,
  DocumentMoveRunStatus,
  MoveConflict,
  MovedItem,
  MoveItem,
  MoveRefusal,
} from '@/lib/projects/document-move-runs/types'

export const documentMoveRuns = pgTable(
  'document_move_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    scope: text('scope').$type<DocumentMoveRunScope>().notNull(),
    projectId: uuid('project_id'),
    requestedBy: text('requested_by').notNull(),
    status: text('status').$type<DocumentMoveRunStatus>().notNull(),
    targetFolderId: uuid('target_folder_id'),
    items: jsonb('items').$type<MoveItem[]>().notNull().default([]),
    cursor: integer('cursor').notNull().default(0),
    moved: jsonb('moved').$type<MovedItem[]>().notNull().default([]),
    refusals: jsonb('refusals').$type<MoveRefusal[]>().notNull().default([]),
    conflicts: jsonb('conflicts').$type<MoveConflict[]>().notNull().default([]),
    skippedIds: jsonb('skipped_ids').$type<string[]>().notNull().default([]),
    returnCursor: integer('return_cursor').notNull().default(0),
    returned: jsonb('returned').$type<MovedItem[]>().notNull().default([]),
    returnFailures: jsonb('return_failures').$type<MoveRefusal[]>().notNull().default([]),
    jobId: uuid('job_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [index('document_move_runs_requester_recent_idx').on(table.organizationId, table.requestedBy, table.createdAt.desc())]
)

export type DocumentMoveRun = typeof documentMoveRuns.$inferSelect
