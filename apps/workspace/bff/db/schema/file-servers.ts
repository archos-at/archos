import { sql } from 'drizzle-orm'
import { bigint, boolean, check, foreignKey, index, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import type { CallError, FileServerPlatform, FileServerTool, ReadingProgress, ReportedUpdate, SharedFolder } from '@/lib/file-server/wire'
import { documents } from './documents'
import { projects } from './projects'

const at = (name: string) => timestamp(name, { withTimezone: true })

export const fileServerCodes = pgTable(
  'file_server_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    organizationId: text('organization_id').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
    usedAt: at('used_at'),
  },
  (table) => ({ personIdx: index('idx_file_server_codes_person').on(table.organizationId, table.createdBy) })
)

export const fileServers = pgTable(
  'file_servers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    machineId: uuid('machine_id').notNull(),
    name: text('name').notNull(),
    platform: text('platform').$type<FileServerPlatform>().notNull(),
    version: text('version').notNull(),
    credentialSelector: text('credential_selector'),
    credentialHash: text('credential_hash'),
    folders: jsonb('folders').$type<SharedFolder[]>().notNull(),
    reading: jsonb('reading').$type<ReadingProgress>(),
    reportedUpdate: jsonb('reported_update').$type<ReportedUpdate>(),
    connectedBy: text('connected_by').notNull(),
    connectedAt: at('connected_at').notNull().defaultNow(),
    lastSeenAt: at('last_seen_at').notNull().defaultNow(),
  },
  (table) => ({
    idOrganization: unique('file_servers_id_organization').on(table.id, table.organizationId),
    machine: unique('file_servers_machine').on(table.organizationId, table.machineId),
    platformKnown: check('file_servers_platform_known', sql`${table.platform} IN ('windows', 'macos', 'linux')`),
    selectorUniq: uniqueIndex('uniq_file_servers_selector').on(table.credentialSelector),
    organizationIdx: index('idx_file_servers_organization').on(table.organizationId, table.name),
  })
)
export type FileServer = typeof fileServers.$inferSelect

export const fileServerLinks = pgTable(
  'file_server_links',
  {
    projectId: uuid('project_id').notNull(),
    serverId: uuid('server_id').notNull(),
    folder: text('folder').notNull(),
    folderId: text('folder_id'),
    missingSince: at('missing_since'),
    /** What it is called under `/server/`. */
    name: text('name').notNull(),
    organizationId: text('organization_id').notNull(),
    linkedBy: text('linked_by').notNull(),
    linkedAt: at('linked_at').notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.projectId, table.serverId, table.folder] }),
    ownName: unique('file_server_links_name').on(table.projectId, table.name),
    project: foreignKey({ name: 'file_server_links_project_fk', columns: [table.projectId, table.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete('cascade'),
    server: foreignKey({ name: 'file_server_links_server_fk', columns: [table.serverId, table.organizationId], foreignColumns: [fileServers.id, fileServers.organizationId] }).onDelete('cascade'),
    serverIdx: index('idx_file_server_links_server').on(table.serverId),
  })
)
export type FileServerLink = typeof fileServerLinks.$inferSelect

export const fileServerCalls = pgTable(
  'file_server_calls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    serverId: uuid('server_id').notNull(),
    organizationId: text('organization_id').notNull(),
    askedBy: text('asked_by').notNull(),
    /** The same for every call one question became, one to each linked folder. */
    questionId: uuid('question_id').notNull(),
    tool: text('tool').$type<FileServerTool>().notNull(),
    arguments: jsonb('arguments').$type<Record<string, unknown>>().notNull(),
    fileId: uuid('file_id'),
    fileSize: bigint('file_size', { mode: 'number' }),
    fileSha256: text('file_sha256'),
    fileRefused: text('file_refused').$type<'too_large' | 'quota'>(),
    status: text('status').$type<'queued' | 'running' | 'completed' | 'failed'>().notNull().default('queued'),
    error: jsonb('error').$type<CallError>(),
    createdAt: at('created_at').notNull().defaultNow(),
    startedAt: at('started_at'),
    givenAgain: boolean('given_again').notNull().default(false),
    finishedAt: at('finished_at'),
    deadlineAt: at('deadline_at').notNull(),
  },
  (table) => ({
    idOrganization: unique('file_server_calls_id_organization').on(table.id, table.organizationId),
    server: foreignKey({ name: 'file_server_calls_server_fk', columns: [table.serverId, table.organizationId], foreignColumns: [fileServers.id, fileServers.organizationId] }).onDelete('cascade'),
    statusKnown: check('file_server_calls_status_known', sql`${table.status} IN ('queued', 'running', 'completed', 'failed')`),
    queueIdx: index('idx_file_server_calls_queue').on(table.serverId, table.createdAt).where(sql`${table.status} = 'queued'`),
    serverIdx: index('idx_file_server_calls_server').on(table.serverId, table.status),
  })
)
export type FileServerCall = typeof fileServerCalls.$inferSelect

export const fileServerAnswers = pgTable(
  'file_server_answers',
  {
    callId: uuid('call_id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    content: text('content').notNull(),
  },
  (table) => ({ call: foreignKey({ name: 'file_server_answers_call_fk', columns: [table.callId, table.organizationId], foreignColumns: [fileServerCalls.id, fileServerCalls.organizationId] }).onDelete('cascade') })
)

export const fileServerKeptFiles = pgTable(
  'file_server_kept_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id'),
    serverId: uuid('server_id'),
    serverName: text('server_name').notNull(),
    /** The shared folder's name, then the way below it. */
    path: text('path').notNull(),
    pathKey: text('path_key').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    modifiedAt: at('modified_at').notNull(),
    sha256: text('sha256').notNull(),
    keptBy: text('kept_by').notNull(),
    keptAt: at('kept_at').notNull().defaultNow(),
    toldNewer: at('told_newer'),
  },
  (table) => ({
    project: foreignKey({ name: 'file_server_kept_files_project_fk', columns: [table.projectId, table.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete('cascade'),
    server: foreignKey({ name: 'file_server_kept_files_server_fk', columns: [table.serverId, table.organizationId], foreignColumns: [fileServers.id, fileServers.organizationId] }).onDelete('set null'),
    document: foreignKey({ name: 'file_server_kept_files_document_fk', columns: [table.documentId, table.organizationId], foreignColumns: [documents.id, documents.organizationId] }).onDelete('cascade'),
    pathIdx: index('idx_file_server_kept_files_path').on(table.projectId, table.pathKey, table.keptAt),
    documentIdx: index('idx_file_server_kept_files_document').on(table.documentId, table.keptAt),
    serverIdx: index('idx_file_server_kept_files_server').on(table.serverId),
  })
)
export type FileServerKeptFile = typeof fileServerKeptFiles.$inferSelect

export const fileServerKeeps = pgTable(
  'file_server_keeps',
  {
    projectId: uuid('project_id').notNull(),
    pathKey: text('path_key').notNull(),
    organizationId: text('organization_id').notNull(),
    holder: uuid('holder').notNull(),
    heldUntil: at('held_until').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.projectId, table.pathKey] }),
    project: foreignKey({ name: 'file_server_keeps_project_fk', columns: [table.projectId, table.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete('cascade'),
  })
)
