import { sql } from 'drizzle-orm'
import { check, date, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { FINDING_STATES, type FindingState } from '@/lib/annotations/finding'
import type { BcfSourceWord } from '@/lib/annotations/bcf-import-wire'
import { SET_ASIDE_REASONS, type SetAsideReason } from '@/lib/annotations/set-aside-wire'
import {
  ANNOTATION_AUTHORS,
  ANNOTATION_KINDS,
  ANNOTATION_STATUSES,
  DONE_HOWS,
  type AnnotationAuthor,
  type AnnotationKind,
  type AnnotationStatus,
  type DoneHow,
  type MarkMention,
} from '@/lib/annotations/types'
import { MAX_ISSUE_BODY, type ProjectIssueStatus } from '@/lib/project-issues/vocabulary'
import type { HandedAnswer } from '@/lib/project-issues/wire'
import { conversations } from './conversations'
import { documents } from './documents'
import { mentionsBounded } from './mentions-bounded'
import { messages } from './messages'
import { projects } from './projects'

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '))
const ISSUE_KINDS = ANNOTATION_KINDS.filter((kind) => kind !== 'change')

/** At home in a project when handed over from an answer (ADR-0228), else on a document, as its Anmerkung (migration 0374). */
export const projectIssues = pgTable(
  'project_issues',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id'),
    homeDocumentId: uuid('home_document_id'),
    number: integer('number'),
    body: text('body').notNull(),
    status: text('status').$type<AnnotationStatus>().notNull().default('open'),
    assigneeUserId: text('assignee_user_id'),
    dueOn: date('due_on', { mode: 'string' }),
    conversationId: text('conversation_id'),
    answerMessageId: uuid('answer_message_id'),
    answer: jsonb('answer').$type<HandedAnswer>(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    closedBy: text('closed_by'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    kind: text('kind').$type<Exclude<AnnotationKind, 'change'>>(),
    title: text('title'),
    mentions: jsonb('mentions').$type<MarkMention[]>().notNull().default([]),
    basis: text('basis'),
    finding: text('finding').$type<FindingState>(),
    findingGroupId: uuid('finding_group_id'),
    findingSubject: text('finding_subject'),
    setAsideReason: text('set_aside_reason').$type<SetAsideReason>(),
    setAsideNote: text('set_aside_note'),
    authorKind: text('author_kind').$type<AnnotationAuthor>().notNull().default('person'),
    acceptedBy: text('accepted_by'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    delegatedBy: text('delegated_by'),
    delegatedAt: timestamp('delegated_at', { withTimezone: true }),
    doneBy: text('done_by'),
    doneAt: timestamp('done_at', { withTimezone: true }),
    doneHow: text('done_how').$type<DoneHow>(),
    doneIn: text('done_in'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    sourceAuthor: text('source_author'),
    sourceDate: timestamp('source_date', { withTimezone: true }),
    sourceWords: jsonb('source_words').$type<BcfSourceWord[]>(),
  },
  (table) => ({
    projectFk: foreignKey({
      name: 'project_issues_project_fk',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    homeDocumentFk: foreignKey({
      name: 'project_issues_home_document_fk',
      columns: [table.homeDocumentId],
      foreignColumns: [documents.id],
    }).onDelete('cascade'),
    homeDocumentIdx: index('idx_project_issues_home_document').on(table.homeDocumentId).where(sql`${table.homeDocumentId} IS NOT NULL`),
    conversationFk: foreignKey({
      name: 'project_issues_conversation_fk',
      columns: [table.conversationId],
      foreignColumns: [conversations.id],
    }).onDelete('set null'),
    answerMessageFk: foreignKey({
      name: 'project_issues_answer_message_fk',
      columns: [table.answerMessageId],
      foreignColumns: [messages.id],
    }).onDelete('set null'),
    numberUniq: uniqueIndex('uniq_project_issues_number').on(table.projectId, table.number),
    listIdx: index('idx_project_issues_list').on(table.organizationId, table.projectId, table.status),
    conversationIdx: index('idx_project_issues_conversation').on(table.conversationId),
    answerMessageIdx: index('idx_project_issues_answer_message').on(table.answerMessageId),
    dueIdx: index('idx_project_issues_due')
      .on(table.dueOn)
      .where(sql`${table.status} = 'open' AND ${table.assigneeUserId} IS NOT NULL AND ${table.dueOn} IS NOT NULL`),
    numberPositive: check('project_issues_number_positive', sql`${table.number} >= 1`),
    statusKnown: check('project_issues_status_known', sql`${table.status} IN (${list(ANNOTATION_STATUSES)})`),
    bodyLength: check(
      'project_issues_body_length',
      sql`char_length(btrim(${table.body})) BETWEEN 1 AND ${sql.raw(String(MAX_ISSUE_BODY))}`
    ),
    answerShape: check('project_issues_answer_shape', sql`${table.answer} IS NULL OR jsonb_typeof(${table.answer}) = 'object'`),
    closingComplete: check(
      'project_issues_closing_complete',
      sql`(${table.status} IN ('resolved', 'dismissed')) = (${table.closedBy} IS NOT NULL) AND (${table.closedBy} IS NULL) = (${table.closedAt} IS NULL)`
    ),
    oneHome: check('project_issues_one_home', sql`(${table.projectId} IS NULL) <> (${table.homeDocumentId} IS NULL)`),
    numberedInItsProject: check('project_issues_numbered_in_its_project', sql`(${table.projectId} IS NULL) = (${table.number} IS NULL)`),
    kindKnown: check('project_issues_kind_known', sql`${table.kind} IS NULL OR ${table.kind} IN (${list(ISSUE_KINDS)})`),
    kindOnADocument: check('project_issues_kind_on_a_document', sql`${table.homeDocumentId} IS NULL OR ${table.kind} IS NOT NULL`),
    authorKnown: check('project_issues_author_known', sql`${table.authorKind} IN (${list(ANNOTATION_AUTHORS)})`),
    onlyAgentProposes: check('project_issues_only_agent_proposes', sql`${table.status} <> 'proposed' OR ${table.authorKind} <> 'person'`),
    agentNeedsAPerson: check(
      'project_issues_agent_needs_a_person',
      sql`${table.authorKind} = 'person' OR ${table.status} IN ('proposed', 'dismissed') OR ${table.acceptedBy} IS NOT NULL`
    ),
    acceptanceComplete: check('project_issues_acceptance_complete', sql`(${table.acceptedBy} IS NULL) = (${table.acceptedAt} IS NULL)`),
    delegationComplete: check('project_issues_delegation_complete', sql`(${table.delegatedBy} IS NULL) = (${table.delegatedAt} IS NULL)`),
    delegatedWhileOpen: check('project_issues_delegated_while_open', sql`${table.delegatedBy} IS NULL OR ${table.status} = 'open'`),
    doneComplete: check('project_issues_done_complete', sql`(${table.doneBy} IS NULL) = (${table.doneAt} IS NULL)`),
    doneWhileOpen: check('project_issues_done_while_open', sql`${table.doneAt} IS NULL OR ${table.status} IN ('open', 'resolved')`),
    doneHowKnown: check(
      'project_issues_done_how_known',
      sql`${table.doneHow} IS NULL OR (${table.doneAt} IS NOT NULL AND ${table.doneHow} IN (${list(DONE_HOWS)}))`
    ),
    doneInBounded: check(
      'project_issues_done_in_bounded',
      sql`${table.doneIn} IS NULL OR (${table.doneAt} IS NOT NULL AND char_length(btrim(${table.doneIn})) BETWEEN 1 AND 120)`
    ),
    sentAfterDone: check('project_issues_sent_after_done', sql`${table.sentAt} IS NULL OR ${table.doneAt} IS NOT NULL`),
    findingGrouped: check('project_issues_finding_grouped', sql`(${table.finding} IS NULL) = (${table.findingGroupId} IS NULL)`),
    findingKnown: check('project_issues_finding_known', sql`${table.finding} IS NULL OR ${table.finding} IN (${list(FINDING_STATES)})`),
    subjectOnAFinding: check(
      'project_issues_subject_on_a_finding',
      sql`${table.findingSubject} IS NULL OR (${table.finding} IS NOT NULL AND char_length(btrim(${table.findingSubject})) BETWEEN 1 AND 120)`
    ),
    setAsideReasonKnown: check(
      'project_issues_set_aside_reason_known',
      sql`${table.setAsideReason} IS NULL OR ${table.setAsideReason} IN (${list(SET_ASIDE_REASONS)})`
    ),
    setAsideNoteWithReason: check(
      'project_issues_set_aside_note_with_reason',
      sql`${table.setAsideNote} IS NULL OR (${table.setAsideReason} IS NOT NULL AND char_length(btrim(${table.setAsideNote})) BETWEEN 1 AND 200)`
    ),
    setAsideClosesAFinding: check(
      'project_issues_set_aside_closes_a_finding',
      sql`${table.setAsideReason} IS NULL OR (${table.status} = 'dismissed' AND ${table.finding} IS NOT NULL)`
    ),
    titleLength: check('project_issues_title_length', sql`${table.title} IS NULL OR char_length(btrim(${table.title})) BETWEEN 1 AND 120`),
    basisLength: check('project_issues_basis_length', sql`${table.basis} IS NULL OR char_length(${table.basis}) BETWEEN 1 AND 300`),
    mentionsBounded: check('project_issues_mentions_bounded', mentionsBounded(table.mentions)),
    sourceAuthorLength: check(
      'project_issues_source_author_length',
      sql`${table.sourceAuthor} IS NULL OR char_length(${table.sourceAuthor}) BETWEEN 1 AND 255`
    ),
    sourceWordsList: check('project_issues_source_words_list', sql`${table.sourceWords} IS NULL OR jsonb_typeof(${table.sourceWords}) = 'array'`),
  })
)

type IssueAtHomeInAProject = Pick<
  typeof projectIssues.$inferSelect,
  | 'id' | 'organizationId' | 'body' | 'assigneeUserId' | 'dueOn' | 'conversationId' | 'answerMessageId' | 'answer'
  | 'createdBy' | 'createdAt' | 'updatedAt' | 'closedBy' | 'closedAt'
>

export type ProjectIssueRow = IssueAtHomeInAProject & { projectId: string; number: number; status: ProjectIssueStatus }
