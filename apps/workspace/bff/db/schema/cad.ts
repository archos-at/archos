import { sql } from 'drizzle-orm'
import { bigint, boolean, check, customType, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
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
  CadStoredState,
  CadTakeBack,
  CadUnrehearsed,
  CadWaiting,
  CadWorkDone,
} from '@/lib/cad/wire'
import type { CadTelemetry } from '@/lib/cad/machine-telemetry'
import type { CadShowInput } from '@/lib/cad/show-wire'
import type { CadMachineUpdates } from '@/lib/cad/update-wire'
import type { StoredTrail } from '@/lib/cad/take-back-wire'
import type { CadPicture, CadPlan } from '@/lib/cad/picture'
import type { CadStateFrame, CadStateList, CadStateOccasion } from '@/lib/cad/states/piece'
import { projects } from './projects'

const at = (name: string) => timestamp(name, { withTimezone: true })

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
})

export const cadDevices = pgTable(
  'cad_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    name: text('name'),
    platform: text('platform'),
    model: text('model'),
    connectorVersion: text('connector_version'),
    credential: text('credential').$type<'code' | 'token'>().notNull(),
    credentialSelector: text('credential_selector').notNull(),
    credentialHash: text('credential_hash').notNull(),
    codeExpiresAt: at('code_expires_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    connectedAt: at('connected_at'),
    lastSeenAt: at('last_seen_at'),
    problem: text('problem'),
    telemetry: text('telemetry').$type<CadTelemetry>().notNull().default('on'),
    addonVersion: text('addon_version'),
    cadLanguage: text('cad_language'),
    updatesBy: text('updates_by').$type<CadMachineUpdates>(),
  },
  (table) => ({
    credentialKnown: check('cad_devices_credential_known', sql`${table.credential} IN ('code', 'token')`),
    telemetryKnown: check('cad_devices_telemetry_known', sql`${table.telemetry} IN ('on', 'errors', 'off')`),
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
    highlighted: boolean('highlighted').notNull().default(false),
    stateHash: text('state_hash'),
    lastSeenAt: at('last_seen_at').notNull().defaultNow(),
    usedAt: at('used_at').notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.deviceId, table.id] }),
    personIdx: index('idx_cad_instances_person').on(table.organizationId, table.userId, table.lastSeenAt),
  })
)
export type CadInstance = typeof cadInstances.$inferSelect

export const cadModels = pgTable(
  'cad_models',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    teamworkKey: text('teamwork_key'),
    documentId: uuid('document_id'),
    pausedAt: at('paused_at'),
    pausedBy: text('paused_by'),
    copyingSince: at('copying_since').notNull().defaultNow(),
    createdBy: text('created_by').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => ({
    idProject: unique('cad_models_id_project').on(table.id, table.projectId),
    teamworkUniq: uniqueIndex('uniq_cad_models_teamwork').on(table.projectId, table.teamworkKey).where(sql`${table.teamworkKey} IS NOT NULL`),
    documentUniq: uniqueIndex('uniq_cad_models_document').on(table.documentId).where(sql`${table.documentId} IS NOT NULL`),
  })
)
export type CadModel = typeof cadModels.$inferSelect

export const cadPieces = pgTable(
  'cad_pieces',
  {
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    hash: text('hash').notNull(),
    content: bytea('content').notNull(),
    askedAt: at('asked_at').notNull().defaultNow(),
  },
  (table) => ({ pk: primaryKey({ columns: [table.projectId, table.hash] }) })
)

export const cadStates = pgTable(
  'cad_states',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    modelId: uuid('model_id').notNull(),
    contentHash: text('content_hash').notNull(),
    frame: jsonb('frame').$type<CadStateFrame>().notNull(),
    elements: jsonb('elements').$type<CadStateList>().notNull(),
    occasion: text('occasion').$type<CadStateOccasion>().notNull(),
    message: text('message'),
    versionId: uuid('version_id'),
    createdBy: text('created_by').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => ({
    model: foreignKey({ name: 'cad_states_model', columns: [table.modelId, table.projectId], foreignColumns: [cadModels.id, cadModels.projectId] }).onDelete('cascade'),
    modelIdx: index('idx_cad_states_model').on(table.modelId, table.createdAt),
    versionIdx: index('idx_cad_states_version').on(table.versionId).where(sql`${table.versionId} IS NOT NULL`),
  })
)
export type CadState = typeof cadStates.$inferSelect

export const cadProjectLinks = pgTable(
  'cad_project_links',
  {
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    projectKey: text('project_key').notNull(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    modelId: uuid('model_id').references(() => cadModels.id, { onDelete: 'set null' }),
    /** Null: linked before anybody asked. */
    shares: boolean('shares'),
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
    personWaits: boolean('person_waits').notNull().default(false),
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
    unrehearsed: jsonb('unrehearsed').$type<CadUnrehearsed[]>().notNull().default([]),
    takeBack: text('take_back').$type<CadTakeBack>().notNull().default('not'),
    stays: jsonb('stays').$type<string[]>().notNull().default([]),
    trail: jsonb('trail').$type<StoredTrail>(),
    outdatedZones: jsonb('outdated_zones').$type<CadOutdatedZone[]>().notNull().default([]),
    reason: text('reason'),
    cautions: jsonb('cautions').$type<(string | { text: string; elements: string[] })[]>().notNull().default([]),
    leftOut: jsonb('left_out').$type<CadLeftOut[]>().notNull().default([]),
    leftOutRows: jsonb('left_out_rows').$type<CadChangeRow[]>().notNull().default([]),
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
    takeBackKnown: check('cad_changes_take_back_known', sql`${table.takeBack} IN ('whole', 'partly', 'not')`),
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
    paintedNothing: boolean('painted_nothing').notNull().default(false),
    shownAt: at('shown_at').notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.organizationId, table.userId, table.answerId] }),
    projectIdx: index('idx_cad_showings_project').on(table.projectId),
  })
)
export type CadShowing = typeof cadShowings.$inferSelect
