import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { BinEntryRefusal, BinEntryRunKind, BinEntryRunScope, BinEntryRunStatus } from '@/lib/projects/bin-entry-runs/types'

export const binEntryRuns = pgTable(
  'bin_entry_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    scope: text('scope').$type<BinEntryRunScope>().notNull(),
    projectId: uuid('project_id'),
    requestedBy: text('requested_by').notNull(),
    kind: text('kind').$type<BinEntryRunKind>().notNull(),
    status: text('status').$type<BinEntryRunStatus>().notNull(),
    entryIds: jsonb('entry_ids').$type<string[]>().notNull().default([]),
    cursor: integer('cursor').notNull().default(0),
    doneIds: jsonb('done_ids').$type<string[]>().notNull().default([]),
    refusals: jsonb('refusals').$type<BinEntryRefusal[]>().notNull().default([]),
    jobId: uuid('job_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [index('bin_entry_runs_requester_recent_idx').on(table.organizationId, table.requestedBy, table.createdAt.desc())]
)

export type BinEntryRun = typeof binEntryRuns.$inferSelect
