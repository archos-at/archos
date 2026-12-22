import { sql } from 'drizzle-orm'
import { bigint, boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import type {
  CadCallError,
  CadCallPurpose,
  CadChangeInput,
  CadChangeOutcome,
  CadChangeRow,
  CadCheckReport,
  CadLeftOut,
  CadOutdatedZone,
  CadSelection,
  CadShowInput,
  CadStoredState,
  CadWaiting,
  CadWorkDone,
} from '@/lib/cad/wire'
import type { CadPicture, CadPlan } from '@/lib/cad/picture'
import { projects } from './projects'

const at = (name: string) => timestamp(name, { withTimezone: true })

export const cadDevices = pgTable(
  'cad_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    name: text('name'),
    platform: text('platform'),
    connectorVersion: text('connector_version'),
    credential: text('credential').$type<'code' | 'token'>().notNull(),
    credentialSelector: text('credential_selector').notNull(),
    credentialHash: text('credential_hash').notNull(),
    codeExpiresAt: at('code_expires_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    connectedAt: at('connected_at'),
    lastSeenAt: at('last_seen_at'),
    problem: text('problem'),
  },
  (table) => ({
    credentialKnown: check('cad_devices_credential_known', sql`${table.credential} IN ('code', 'token')`),
    selectorUniq: uniqueIndex('uniq_cad_devices_selector').on(table.credentialSelector),
    personIdx: index('idx_cad_devices_person').on(table.organizationId, table.userId, table.createdAt),
  })
)
export type CadDevice = typeof cadDevices.$inferSelect

export const cadInstances = pgTable(
  'cad_instances',
  {
    id: uuid('id').notNull(),
    deviceId: uuid('device_id').notNull().references(() => cadDevices.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    projectKey: text('project_key').notNull(),
    projectName: text('project_name').notNull(),
    projectKind: text('project_kind').$type<'solo' | 'teamwork' | 'untitled'>().notNull(),
    cadVersion: text('cad_version').notNull(),
    addonVersion: text('addon_version'),
    warning: text('warning'),
    modelRevision: text('model_revision'),
    selection: jsonb('selection').$type<CadSelection>(),
    waiting: text('waiting').$type<CadWaiting>(),
    lastSeenAt: at('last_seen_at').notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.deviceId, table.id] }),
    personIdx: index('idx_cad_instances_person').on(table.organizationId, table.userId, table.lastSeenAt),
  })
)
export type CadInstance = typeof cadInstances.$inferSelect

export const cadProjectLinks = pgTable(
  'cad_project_links',
  {
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    projectKey: text('project_key').notNull(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    linkedAt: at('linked_at').notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.organizationId, table.userId, table.projectKey] }),
    projectIdx: index('idx_cad_project_links_project').on(table.projectId),
  })
)

export const cadCalls = pgTable(
  'cad_calls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deviceId: uuid('device_id').references(() => cadDevices.id, { onDelete: 'set null' }),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    instanceId: uuid('instance_id').notNull(),
    kind: text('kind').notNull(),
    input: jsonb('input').notNull(),
    purpose: jsonb('purpose').$type<CadCallPurpose>(),
    fileId: uuid('file_id'),
    fileBytes: bigint('file_bytes', { mode: 'number' }),
    work: jsonb('work').$type<CadWorkDone>(),
    status: text('status').$type<'queued' | 'running' | 'completed' | 'failed'>().notNull().default('queued'),
    result: jsonb('result'),
    error: jsonb('error').$type<CadCallError>(),
    createdAt: at('created_at').notNull().defaultNow(),
    startedAt: at('started_at'),
    finishedAt: at('finished_at'),
    deadlineAt: at('deadline_at').notNull(),
  },
  (table) => ({
    statusKnown: check('cad_calls_status_known', sql`${table.status} IN ('queued', 'running', 'completed', 'failed')`),
    queueIdx: index('idx_cad_calls_queue').on(table.deviceId, table.createdAt).where(sql`${table.status} = 'queued'`),
  })
)
export type CadCall = typeof cadCalls.$inferSelect

export const cadChanges = pgTable(
  'cad_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    projectKey: text('project_key').notNull(),
    cadProjectName: text('cad_project_name').notNull(),
    title: text('title').notNull(),
    input: jsonb('input').$type<CadChangeInput>().notNull(),
    basis: text('basis').notNull(),
    changes: jsonb('changes').$type<CadChangeRow[]>().notNull(),
    status: text('status').$type<CadStoredState>().notNull().default('previewed'),
    outcome: jsonb('outcome').$type<CadChangeOutcome>(),
    picture: jsonb('picture').$type<CadPicture>(),
    rehearsed: boolean('rehearsed').notNull().default(true),
    outdatedZones: jsonb('outdated_zones').$type<CadOutdatedZone[]>().notNull().default([]),
    reason: text('reason'),
    leftOut: jsonb('left_out').$type<CadLeftOut[]>().notNull().default([]),
    leftOutRows: jsonb('left_out_rows').$type<CadChangeRow[]>().notNull().default([]),
    inverseSteps: jsonb('inverse_steps').$type<CadChangeInput['steps']>(),
    undoSteps: jsonb('undo_steps').$type<CadChangeInput['steps']>(),
    conversationId: text('conversation_id'),
    supersededBy: uuid('superseded_by'),
    dismissedAt: at('dismissed_at'),
    withdrawnAt: at('withdrawn_at'),
    revertOf: uuid('revert_of'),
    createdAt: at('created_at').notNull().defaultNow(),
    decidedAt: at('decided_at'),
    finishedAt: at('finished_at'),
  },
  (table) => ({
    statusKnown: check('cad_changes_status_known', sql`${table.status} IN ('previewed', 'applying', 'applied', 'refused', 'unknown')`),
    projectIdx: index('idx_cad_changes_project').on(table.organizationId, table.userId, table.projectId, table.createdAt),
  })
)
export type CadChange = typeof cadChanges.$inferSelect

export const cadChecks = pgTable(
  'cad_checks',
  {
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    projectKey: text('project_key').notNull(),
    cadProjectName: text('cad_project_name').notNull(),
    modelRevision: text('model_revision'),
    report: jsonb('report').$type<CadCheckReport>().notNull(),
    checkedAt: at('checked_at').notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.organizationId, table.userId, table.projectId, table.projectKey] }),
    projectIdx: index('idx_cad_checks_project').on(table.projectId),
  })
)
export type CadCheck = typeof cadChecks.$inferSelect

export const cadShowings = pgTable(
  'cad_showings',
  {
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    answerId: uuid('answer_id').notNull(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    instanceId: uuid('instance_id').notNull(),
    input: jsonb('input').$type<CadShowInput>().notNull(),
    elements: integer('elements').notNull(),
    plan: jsonb('plan').$type<CadPlan>(),
    showing: boolean('showing').notNull(),
    shownAt: at('shown_at').notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.organizationId, table.userId, table.answerId] }),
    projectIdx: index('idx_cad_showings_project').on(table.projectId),
  })
)
export type CadShowing = typeof cadShowings.$inferSelect
