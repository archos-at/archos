import { sql } from 'drizzle-orm'
import { check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import {
  PROPOSAL_SCOPES,
  PROPOSED_CHANGE_KINDS,
  PROPOSED_CHANGE_STATUSES,
  type ProposalScope,
  type ProposedChangeKind,
  type ProposedChangeResult,
  type ProposedChangeStatus,
} from '@/lib/proposals/types'
import { DECISION_SOURCES, type DecisionFacts, type DecisionSource } from '@/lib/autonomy/wire'
import { conversations } from './conversations'
import { projects } from './projects'
import { AGENT_KINDS } from '@/lib/agent-kind'

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '))

export const PROPOSER_KINDS = ['person', ...AGENT_KINDS] as const
export type ProposerKind = (typeof PROPOSER_KINDS)[number]

export const APPLIED_STATUSES = ['applied', 'partially_applied', 'failed'] as const satisfies readonly ProposedChangeStatus[]

export const proposedChanges = pgTable(
  'proposed_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id'),
    scope: text('scope').$type<ProposalScope>().notNull().default('project'),
    kind: text('kind').$type<ProposedChangeKind>().notNull(),
    payload: jsonb('payload').$type<unknown>().notNull(),
    status: text('status').$type<ProposedChangeStatus>().notNull().default('proposed'),
    proposedByKind: text('proposed_by_kind').$type<ProposerKind>().notNull(),
    onBehalfOf: text('on_behalf_of').notNull(),
    originConversationId: text('origin_conversation_id'),
    originMessageId: uuid('origin_message_id'),
    originCardIndex: integer('origin_card_index'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: text('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    results: jsonb('results').$type<ProposedChangeResult[]>(),
    applyingBy: text('applying_by'),
    applyingSince: timestamp('applying_since', { withTimezone: true }),
    originTraceId: text('origin_trace_id'),
    ownShelfOf: text('own_shelf_of'),
    decisionSource: text('decision_source').$type<DecisionSource>(),
    decisionFacts: jsonb('decision_facts').$type<DecisionFacts>(),
  },
  (table) => ({
    projectFk: foreignKey({
      name: 'proposed_changes_project_fkey',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    conversationFk: foreignKey({
      name: 'proposed_changes_conversation_fkey',
      columns: [table.originConversationId, table.organizationId],
      foreignColumns: [conversations.id, conversations.organizationId],
    }).onDelete('cascade'),
    organizationIdx: index('idx_proposed_changes_organization_id').on(table.organizationId),
    projectCreatedIdx: index('idx_proposed_changes_project_created').on(table.projectId, table.createdAt),
    conversationIdx: index('idx_proposed_changes_conversation').on(table.originConversationId),
    openIdx: index('idx_proposed_changes_open')
      .on(table.organizationId, table.scope, table.projectId)
      .where(sql`${table.status} = 'proposed'`),
    scopeKnown: check('proposed_changes_scope_known', sql`${table.scope} IN (${list(PROPOSAL_SCOPES)})`),
    scopeOwner: check('proposed_changes_scope_owner', sql`(${table.scope} = 'project') = (${table.projectId} IS NOT NULL)`),
    officeShelfMove: check(
      'proposed_changes_office_shelf_move',
      sql`${table.scope} <> 'office_shelf' OR COALESCE(${table.kind} = 'file_operation' AND ${table.payload}->>'operation' = 'move' AND jsonb_typeof(${table.payload}->'operations') = 'array' AND jsonb_path_exists(${table.payload}, '$.operations[0]') AND NOT jsonb_path_exists(${table.payload}, '$.operations[*] ? (!(@.source == "office"))'), false)`
    ),
    organizationOperation: check(
      'proposed_changes_organization_operation',
      sql`${table.scope} <> 'organization' OR ${table.kind} = 'operation'`
    ),
    openOperationUidx: uniqueIndex('uniq_proposed_changes_open_operation')
      .on(
        table.organizationId,
        table.originConversationId,
        table.onBehalfOf,
        sql`(${table.payload}->>'operation')`,
        sql`md5((${table.payload}->'input')::text)`
      )
      .where(sql`${table.kind} = 'operation' AND ${table.status} = 'proposed' AND ${table.originConversationId} IS NOT NULL`),
    originCardUidx: uniqueIndex('uniq_proposed_changes_origin_card')
      .on(table.organizationId, table.originMessageId, table.originCardIndex)
      .where(sql`${table.originCardIndex} IS NOT NULL`),
    cardIndexNonnegative: check(
      'proposed_changes_card_index_nonnegative',
      sql`${table.originCardIndex} IS NULL OR ${table.originCardIndex} >= 0`
    ),
    cardIndexNeedsMessage: check(
      'proposed_changes_card_index_needs_message',
      sql`${table.originCardIndex} IS NULL OR ${table.originMessageId} IS NOT NULL`
    ),
    kindKnown: check('proposed_changes_kind_known', sql`${table.kind} IN (${list(PROPOSED_CHANGE_KINDS)})`),
    statusKnown: check('proposed_changes_status_known', sql`${table.status} IN (${list(PROPOSED_CHANGE_STATUSES)})`),
    proposerKnown: check('proposed_changes_proposer_known', sql`${table.proposedByKind} IN (${list(PROPOSER_KINDS)})`),
    payloadObject: check('proposed_changes_payload_object', sql`jsonb_typeof(${table.payload}) = 'object'`),
    decisionComplete: check(
      'proposed_changes_decision_complete',
      sql`(${table.status} <> 'proposed') = (${table.decidedBy} IS NOT NULL) AND (${table.decidedBy} IS NULL) = (${table.decidedAt} IS NULL)`
    ),
    resultsWhenApplied: check(
      'proposed_changes_results_when_applied',
      sql`(${table.status} IN (${list(APPLIED_STATUSES)})) = (${table.results} IS NOT NULL)`
    ),
    resultsArray: check(
      'proposed_changes_results_array',
      sql`${table.results} IS NULL OR jsonb_typeof(${table.results}) = 'array'`
    ),
    claimComplete: check(
      'proposed_changes_claim_complete',
      sql`(${table.applyingBy} IS NULL) = (${table.applyingSince} IS NULL)`
    ),
    ownShelfOfProposer: check(
      'proposed_changes_own_shelf_of_proposer',
      sql`${table.ownShelfOf} IS NULL OR (${table.ownShelfOf} = ${table.onBehalfOf} AND ${table.projectId} IS NULL AND ${table.kind} = 'operation' AND ${table.originConversationId} IS NOT NULL)`
    ),
    decisionSourceKnown: check(
      'proposed_changes_decision_source_known',
      sql`${table.decisionSource} IS NULL OR ${table.decisionSource} IN (${list(DECISION_SOURCES)})`
    ),
    modeStatesFacts: check(
      'proposed_changes_mode_states_facts',
      sql`${table.decisionSource} IS DISTINCT FROM 'mode' OR (${table.decisionFacts} IS NOT NULL AND ${table.kind} = 'operation' AND ${table.originConversationId} IS NOT NULL)`
    ),
    claimWhileProposed: check(
      'proposed_changes_claim_while_proposed',
      sql`${table.applyingBy} IS NULL OR ${table.status} = 'proposed'`
    ),
  })
)

export type ProposedChangeRow = typeof proposedChanges.$inferSelect
export type NewProposedChangeRow = typeof proposedChanges.$inferInsert
