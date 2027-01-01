import { boolean, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { KeepItem, KeepRunStatus, SameName } from '@/lib/file-server/keep-runs/types'
import type { KeptFile } from '@/lib/file-server/wire'
import { projects } from './projects'

const at = (name: string) => timestamp(name, { withTimezone: true })

/** `files` holds what became of the first `cursor` of the `items`, in their order. */
export const fileServerKeepRuns = pgTable(
  'file_server_keep_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    requestedBy: text('requested_by').notNull(),
    status: text('status').$type<KeepRunStatus>().notNull(),
    fromFolder: text('from_folder'),
    matchesFolders: boolean('matches_folders').notNull(),
    folderId: uuid('folder_id'),
    sameName: text('same_name').$type<SameName>().notNull(),
    items: jsonb('items').$type<KeepItem[]>().notNull(),
    cursor: integer('cursor').notNull().default(0),
    files: jsonb('files').$type<KeptFile[]>().notNull().default([]),
    problem: text('problem'),
    awaySince: at('away_since'),
    jobId: uuid('job_id'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    finishedAt: at('finished_at'),
  },
  (table) => [
    foreignKey({ name: 'file_server_keep_runs_project_fk', columns: [table.projectId, table.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete('cascade'),
    index('idx_file_server_keep_runs_requester').on(table.projectId, table.requestedBy, table.createdAt.desc()),
  ]
)
export type FileServerKeepRun = typeof fileServerKeepRuns.$inferSelect
