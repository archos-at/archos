import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import {
  DECISION_ACTS,
  DECISION_SOURCES,
  DECISION_BASES,
  DECISION_DOCUMENT_KINDS,
  DECISION_STATUSES,
  MAX_DECIDER_NAME,
  MAX_DECISION_PART,
  MAX_DECISION_REASON,
  MAX_DECISION_SOURCE,
  MAX_DECISION_STATEMENT,
  type DecisionAct,
  type DecisionSource,
  type DecisionBasis,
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
    teamStatement: text('team_statement'),
    topic: text('topic'),
    appliesTo: text('applies_to'),
    status: text('status').$type<DecisionStatus>().notNull(),
    decidedByUserId: text('decided_by_user_id'),
    decidedByName: text('decided_by_name'),
    decidedOn: date('decided_on', { mode: 'string' }),
    basis: text('basis').$type<DecisionBasis>(),
    reason: text('reason'),
    askedUserId: text('asked_user_id'),
    /** When the person asked was last reminded; a newly asked one starts without. */
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    confirmedBy: text('confirmed_by'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    /** The revision the yes was given to: what came later, whoever confirmed did not see. */
    confirmedRevision: integer('confirmed_revision'),
    internal: boolean('internal').notNull().default(false),
    restrictedFolderIds: uuid('restricted_folder_ids').array(),
    revision: integer('revision').notNull().default(1),
    createdBy: text('created_by').notNull(),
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
    basisKnown: check('project_decisions_basis_known', sql`${table.basis} IS NULL OR ${table.basis} IN (${list(DECISION_BASES)})`),
    confirmedByAPerson: check(
      'project_decisions_confirmed_by_a_person',
      sql`(${table.status} = 'confirmed') = (${table.confirmedBy} IS NOT NULL) AND (${table.confirmedBy} IS NULL) = (${table.confirmedAt} IS NULL) AND (${table.confirmedBy} IS NULL) = (${table.confirmedRevision} IS NULL)`
    ),
    onePersonAsked: check('project_decisions_one_person_asked', sql`${table.status} <> 'unconfirmed' OR ${table.askedUserId} IS NOT NULL`),
    oneDecider: check('project_decisions_one_decider', sql`${table.decidedByUserId} IS NULL OR ${table.decidedByName} IS NULL`),
    foldersMeanInternal: check('project_decisions_folders_mean_internal', sql`${table.restrictedFolderIds} IS NULL OR (${table.internal} AND cardinality(${table.restrictedFolderIds}) > 0)`),
    appliesToLength: check(
      'project_decisions_applies_to_length',
      sql`${table.appliesTo} IS NULL OR char_length(btrim(${table.appliesTo})) BETWEEN 1 AND ${max(MAX_DECISION_PART)}`
    ),
    statementLength: check('project_decisions_statement_length', sql`char_length(btrim(${table.statement})) BETWEEN 1 AND ${max(MAX_DECISION_STATEMENT)}`),
    teamStatementLength: check(
      'project_decisions_team_statement_length',
      sql`${table.teamStatement} IS NULL OR char_length(btrim(${table.teamStatement})) BETWEEN 1 AND ${max(MAX_DECISION_STATEMENT)}`
    ),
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
    onlyFor: text('only_for'),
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
    partLength: check(
      'project_decision_replacements_part_length',
      sql`${table.onlyFor} IS NULL OR char_length(btrim(${table.onlyFor})) BETWEEN 1 AND ${max(MAX_DECISION_PART)}`
    ),
  })
)
export type ProjectDecisionReplacementRow = typeof projectDecisionReplacements.$inferSelect

/** What a change overwrote, by field; for `replaces_set` the whole list from before. */
export interface DecisionBefore {
  readonly fields?: Record<string, string | null>
  readonly replaces?: readonly { decisionId: string; onlyFor: string | null }[]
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
      sql`NOT (${table.decisionSource} = 'agent' AND ${table.act} IN ('confirmed', 'passed_on', 'denied'))`
    ),
  })
)
export type ProjectDecisionEventRow = typeof projectDecisionEvents.$inferSelect

/** Where a decision was said or written, in the words of then: it outlives the document it names. */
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
    /** The state that was attached: another hash now means the document changed since. */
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

/** What a decision means, for finding it from other projects; `meant` is the wording it was made from. */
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
