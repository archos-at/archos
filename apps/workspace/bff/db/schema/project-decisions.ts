import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import {
  ACTS_OF_A_PERSON,
  DECISION_ACTS,
  DECISION_SOURCES,
  DECISION_DOCUMENT_KINDS,
  DECISION_STATUSES,
  MAX_DECIDER_NAME,
  MAX_DECISION_FOLDER,
  MAX_DECISION_PART,
  MAX_DECISION_REASON,
  MAX_DECISION_SOURCE,
  MAX_DECISION_STATEMENT,
  MAX_OVER_NOTE,
  type DecisionAct,
  type DecisionSource,
  type DecisionDocumentKind,
  type DecisionStatus,
} from '@/lib/project-decisions/vocabulary'
import { documents } from './documents'
import { projects } from './projects'

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '))
const max = (value: number) => sql.raw(String(value))

/** What a project decided, by whom, and who stands behind it (ADR-0234). A decision is replaced or denied, never deleted. */
export const projectDecisions = pgTable(
  'project_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    number: integer('number').notNull(),
    statement: text('statement').notNull(),
    question: text('question'),
    folder: text('folder'),
    appliesTo: text('applies_to'),
    status: text('status').$type<DecisionStatus>().notNull(),
    decidedByUserId: text('decided_by_user_id'),
    decidedByName: text('decided_by_name'),
    decidedOn: date('decided_on', { mode: 'string' }),
    reason: text('reason'),
    askedUserId: text('asked_user_id'),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    returnedAt: timestamp('returned_at', { withTimezone: true }),
    confirmedBy: text('confirmed_by'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    overSaidBy: text('over_said_by'),
    overSaidAt: timestamp('over_said_at', { withTimezone: true }),
    overNote: text('over_note'),
    overAskedUserId: text('over_asked_user_id'),
    internal: boolean('internal').notNull().default(false),
    revision: integer('revision').notNull().default(1),
    createdBy: text('created_by').notNull(),
    writtenBy: text('written_by').notNull(),
    writtenAt: timestamp('written_at', { withTimezone: true }).notNull().defaultNow(),
    byAgent: boolean('by_agent').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    projectFk: foreignKey({
      name: 'project_decisions_project_fk',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    tenantKey: unique('project_decisions_tenant_key').on(table.id, table.projectId, table.organizationId),
    numberUniq: uniqueIndex('uniq_project_decisions_number').on(table.projectId, table.number),
    listIdx: index('idx_project_decisions_list').on(table.organizationId, table.projectId, table.status),
    statusKnown: check('project_decisions_status_known', sql`${table.status} IN (${list(DECISION_STATUSES)})`),
    confirmedByAPerson: check(
      'project_decisions_confirmed_by_a_person',
      sql`CASE ${table.status} WHEN 'confirmed' THEN ${table.confirmedBy} IS NOT NULL WHEN 'outdated' THEN true ELSE ${table.confirmedBy} IS NULL END AND (${table.confirmedBy} IS NULL) = (${table.confirmedAt} IS NULL)`
    ),
    onePersonAsked: check('project_decisions_one_person_asked', sql`${table.status} <> 'unconfirmed' OR ${table.askedUserId} IS NOT NULL`),
    returnedWhileAsked: check('project_decisions_returned_while_asked', sql`${table.returnedAt} IS NULL OR ${table.status} = 'unconfirmed'`),
    overWhileConfirmed: check(
      'project_decisions_over_while_confirmed',
      sql`num_nonnulls(${table.overSaidBy}, ${table.overSaidAt}, ${table.overAskedUserId}) IN (0, 3) AND (${table.overSaidBy} IS NULL OR ${table.status} = 'confirmed') AND (${table.overNote} IS NULL OR (${table.overSaidBy} IS NOT NULL AND char_length(${table.overNote}) <= ${max(MAX_OVER_NOTE)}))`
    ),
    oneDecider: check('project_decisions_one_decider', sql`${table.decidedByUserId} IS NULL OR ${table.decidedByName} IS NULL`),
    appliesToLength: check(
      'project_decisions_applies_to_length',
      sql`${table.appliesTo} IS NULL OR char_length(btrim(${table.appliesTo})) BETWEEN 1 AND ${max(MAX_DECISION_PART)}`
    ),
    statementLength: check('project_decisions_statement_length', sql`char_length(btrim(${table.statement})) BETWEEN 1 AND ${max(MAX_DECISION_STATEMENT)}`),
    folderLength: check('project_decisions_folder_length', sql`${table.folder} IS NULL OR char_length(btrim(${table.folder})) BETWEEN 1 AND ${max(MAX_DECISION_FOLDER)}`),
    reasonLength: check('project_decisions_reason_length', sql`char_length(${table.reason}) <= ${max(MAX_DECISION_REASON)}`),
    deciderLength: check('project_decisions_decider_length', sql`char_length(${table.decidedByName}) <= ${max(MAX_DECIDER_NAME)}`),
  })
)
export type ProjectDecisionRow = typeof projectDecisions.$inferSelect

export const projectDecisionReplacements = pgTable(
  'project_decision_replacements',
  {
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    decisionId: uuid('decision_id').notNull(),
    replacesId: uuid('replaces_id').notNull(),
  },
  (table) => ({
    pk: primaryKey({ name: 'project_decision_replacements_pkey', columns: [table.decisionId, table.replacesId] }),
    decisionFk: foreignKey({
      name: 'project_decision_replacements_decision_fk',
      columns: [table.decisionId, table.projectId, table.organizationId],
      foreignColumns: [projectDecisions.id, projectDecisions.projectId, projectDecisions.organizationId],
    }).onDelete('cascade'),
    replacesFk: foreignKey({
      name: 'project_decision_replacements_replaces_fk',
      columns: [table.replacesId, table.projectId, table.organizationId],
      foreignColumns: [projectDecisions.id, projectDecisions.projectId, projectDecisions.organizationId],
    }).onDelete('cascade'),
    replacesIdx: index('idx_project_decision_replacements_replaces').on(table.replacesId),
    organizationIdx: index('idx_project_decision_replacements_organization_id').on(table.organizationId),
    notItself: check('project_decision_replacements_not_itself', sql`${table.decisionId} <> ${table.replacesId}`),
  })
)
export type ProjectDecisionReplacementRow = typeof projectDecisionReplacements.$inferSelect

export const projectDecisionPairs = pgTable(
  'project_decision_pairs',
  {
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    decisionId: uuid('decision_id').notNull(),
    besideId: uuid('beside_id').notNull(),
  },
  (table) => ({
    pk: primaryKey({ name: 'project_decision_pairs_pkey', columns: [table.decisionId, table.besideId] }),
    decisionFk: foreignKey({
      name: 'project_decision_pairs_decision_fk',
      columns: [table.decisionId, table.projectId, table.organizationId],
      foreignColumns: [projectDecisions.id, projectDecisions.projectId, projectDecisions.organizationId],
    }).onDelete('cascade'),
    besideFk: foreignKey({
      name: 'project_decision_pairs_beside_fk',
      columns: [table.besideId, table.projectId, table.organizationId],
      foreignColumns: [projectDecisions.id, projectDecisions.projectId, projectDecisions.organizationId],
    }).onDelete('cascade'),
    besideIdx: index('idx_project_decision_pairs_beside').on(table.besideId),
    organizationIdx: index('idx_project_decision_pairs_organization_id').on(table.organizationId),
    storedOnce: check('project_decision_pairs_stored_once', sql`${table.decisionId} < ${table.besideId}`),
  })
)

export interface DecisionBefore {
  readonly fields?: Record<string, string | null>
  readonly replaces?: readonly string[]
  readonly beside?: readonly string[]
  readonly endedFor?: string
  readonly note?: string
}

export const projectDecisionEvents = pgTable(
  'project_decision_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    decisionId: uuid('decision_id').notNull(),
    revision: integer('revision').notNull(),
    act: text('act').$type<DecisionAct>().notNull(),
    actorUserId: text('actor_user_id').notNull(),
    decisionSource: text('decision_source').$type<DecisionSource>().notNull(),
    before: jsonb('before').$type<DecisionBefore>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    decisionFk: foreignKey({
      name: 'project_decision_events_decision_fk',
      columns: [table.decisionId],
      foreignColumns: [projectDecisions.id],
    }).onDelete('cascade'),
    revisionUniq: uniqueIndex('uniq_project_decision_events_revision').on(table.decisionId, table.revision),
    organizationIdx: index('idx_project_decision_events_organization_id').on(table.organizationId),
    actKnown: check('project_decision_events_act_known', sql`${table.act} IN (${list(DECISION_ACTS)})`),
    sourceKnown: check('project_decision_events_source_known', sql`${table.decisionSource} IN (${list(DECISION_SOURCES)})`),
    agentNeverAnswers: check(
      'project_decision_events_agent_never_answers',
      sql`NOT (${table.decisionSource} = 'agent' AND ${table.act} IN (${list(ACTS_OF_A_PERSON)}))`
    ),
  })
)
export type ProjectDecisionEventRow = typeof projectDecisionEvents.$inferSelect

export const projectDecisionSources = pgTable(
  'project_decision_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    decisionId: uuid('decision_id').notNull(),
    label: text('label'),
    quote: text('quote'),
    documentId: uuid('document_id'),
    documentName: text('document_name'),
    documentKind: text('document_kind').$type<DecisionDocumentKind>(),
    contentHash: text('content_hash'),
    /** Set as the document is deleted: everybody in the project could open it to the end, so they go on reading its name and words. */
    openToProject: boolean('open_to_project').notNull().default(false),
    addedBy: text('added_by').notNull(),
    addedRevision: integer('added_revision').notNull(),
    removedRevision: integer('removed_revision'),
    /** Not `now()`: documents attached together keep the order they came in. */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  },
  (table) => ({
    addedFk: foreignKey({
      name: 'project_decision_sources_added_fk',
      columns: [table.decisionId, table.addedRevision],
      foreignColumns: [projectDecisionEvents.decisionId, projectDecisionEvents.revision],
    }).onDelete('cascade'),
    removedFk: foreignKey({
      name: 'project_decision_sources_removed_fk',
      columns: [table.decisionId, table.removedRevision],
      foreignColumns: [projectDecisionEvents.decisionId, projectDecisionEvents.revision],
    }).onDelete('cascade'),
    removedLater: check('project_decision_sources_removed_later', sql`${table.removedRevision} > ${table.addedRevision}`),
    documentKindKnown: check(
      'project_decision_sources_document_kind',
      sql`(${table.documentName} IS NULL) = (${table.documentKind} IS NULL) AND ${table.documentKind} IN (${list(DECISION_DOCUMENT_KINDS)})`
    ),
    documentFk: foreignKey({
      name: 'project_decision_sources_document_fk',
      columns: [table.documentId],
      foreignColumns: [documents.id],
    }).onDelete('set null'),
    decisionIdx: index('idx_project_decision_sources_decision').on(table.decisionId, table.createdAt),
    documentIdx: index('idx_project_decision_sources_document').on(table.documentId),
    organizationIdx: index('idx_project_decision_sources_organization_id').on(table.organizationId),
    saysSomething: check(
      'project_decision_sources_says_something',
      sql`${table.label} IS NOT NULL OR ${table.quote} IS NOT NULL OR ${table.documentName} IS NOT NULL`
    ),
    labelLength: check('project_decision_sources_label_length', sql`char_length(${table.label}) <= ${max(MAX_DECISION_SOURCE)}`),
    quoteLength: check('project_decision_sources_quote_length', sql`char_length(${table.quote}) <= ${max(MAX_DECISION_STATEMENT)}`),
  })
)
export type ProjectDecisionSourceRow = typeof projectDecisionSources.$inferSelect

export const projectDecisionMeanings = pgTable(
  'project_decision_meanings',
  {
    decisionId: uuid('decision_id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    meant: text('meant').notNull(),
    embedding: real('embedding').array().notNull(),
    embeddingModel: text('embedding_model').notNull(),
  },
  (table) => ({
    decisionFk: foreignKey({
      name: 'project_decision_meanings_decision_fk',
      columns: [table.decisionId],
      foreignColumns: [projectDecisions.id],
    }).onDelete('cascade'),
    organizationIdx: index('idx_project_decision_meanings_organization_id').on(table.organizationId),
  })
)
