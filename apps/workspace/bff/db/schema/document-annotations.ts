import { and, getViewSelectedFields, ne, notInArray, sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  pgView,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import {
  ANNOTATION_AUTHORS,
  ANNOTATION_KINDS,
  ANNOTATION_SHAPES,
  ANNOTATION_STATUSES,
  AGENT_WAKE_STATUSES,
  AGENT_WAKE_TRIGGERS,
  type AnnotationAuthor,
  type AnnotationKind,
  type AnnotationShape,
  type AnnotationStatus,
  type MarkMention,
  type AgentWakeStatus,
  type ChangeFacts,
  type DoneHow,
  DONE_HOWS,
  type AgentWakeTrigger,
} from '@/lib/annotations/types'
import { FINDING_STATES, type FindingState } from '@/lib/annotations/finding'
import { SET_ASIDE_REASONS, type SetAsideReason } from '@/lib/annotations/set-aside-wire'
import { MAX_MEASURE_POINTS, MEASURE_SHAPES, type KeptReading, type PagePoint } from '@/lib/annotations/measure-shapes'
import { CHANGE_NUMBERS_FROM } from '@/lib/annotations/anmerkung-numbers'
import type { BcfSourceWord } from '@/lib/annotations/bcf-import-wire'
import { CARRY_PLACES, type CarryBefore, type CarryPlace } from '@/lib/annotations/carry-wire'
import { documentVersions } from './document-versions'
import { documents } from './documents'
import { floorOf } from './annotation-number-floors'
import { bcfImports } from './bcf-imports'
import { mentionsBounded } from './mentions-bounded'
import { messages } from './messages'
import { projectIssues } from './project-issues'
import { ANNOTATION_ANCHORS, type AnnotationAnchor } from '@/lib/annotations/viewpoint-wire'
import { MAX_PASSAGE_CHARS, PASSAGE_CONTEXT_CHARS } from '@/lib/annotations/passage-wire'
import { AGENT_KINDS } from '@/lib/agent-kind'

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '))

const annotationColumns = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: text('organization_id').notNull(),
  documentId: uuid('document_id').notNull(),
  versionId: uuid('version_id'),
  number: integer('number').notNull(),
  page: integer('page').notNull(),
  shape: text('shape').$type<AnnotationShape>().notNull(),
  x: doublePrecision('x').notNull(),
  y: doublePrecision('y').notNull(),
  w: doublePrecision('w'),
  h: doublePrecision('h'),
  points: jsonb('points').$type<PagePoint[]>(),
  reading: jsonb('reading').$type<KeptReading>(),
  kind: text('kind').$type<AnnotationKind>().notNull(),
  body: text('body').notNull(),
  mentions: jsonb('mentions').$type<MarkMention[]>().notNull().default([]),
  basis: text('basis'),
  finding: text('finding').$type<FindingState>(),
  findingGroupId: uuid('finding_group_id'),
  findingSubject: text('finding_subject'),
  setAsideReason: text('set_aside_reason').$type<SetAsideReason>(),
  setAsideNote: text('set_aside_note'),
  authorKind: text('author_kind').$type<AnnotationAuthor>().notNull(),
  status: text('status').$type<AnnotationStatus>().notNull(),
  assigneeUserId: text('assignee_user_id'),
  dueOn: date('due_on', { mode: 'string' }),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  acceptedBy: text('accepted_by'),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  closedBy: text('closed_by'),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  delegatedBy: text('delegated_by'),
  delegatedAt: timestamp('delegated_at', { withTimezone: true }),
  carriedFromId: uuid('carried_from_id'),
  answerMessageId: uuid('answer_message_id'),
  title: text('title'),
  sharedWith: text('shared_with').array().notNull().default(sql`'{}'::text[]`),
  doneBy: text('done_by'),
  doneAt: timestamp('done_at', { withTimezone: true }),
  doneHow: text('done_how').$type<DoneHow>(),
  doneIn: text('done_in'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  change: jsonb('change').$type<ChangeFacts>(),
  /** The comparison a change item came from, and which of its differences: written once, whatever reruns (ADR-0218). */
  foundIn: uuid('found_in'),
  foundAt: integer('found_at'),
  carryPlace: text('carry_place').$type<CarryPlace>(),
  carryBefore: jsonb('carry_before').$type<CarryBefore>(),
  carryDeclinedTo: uuid('carry_declined_to'),
  carryUndone: boolean('carry_undone').notNull().default(false),
  anchor: text('anchor').$type<AnnotationAnchor>().notNull().default('page'),
  passageExact: text('passage_exact'),
  passagePrefix: text('passage_prefix'),
  passageSuffix: text('passage_suffix'),
  sourceTopicGuid: uuid('source_topic_guid'),
  importId: uuid('import_id'),
  sourceAuthor: text('source_author'),
  sourceDate: timestamp('source_date', { withTimezone: true }),
  sourceWords: jsonb('source_words').$type<BcfSourceWord[]>(),
})

export const documentAnnotations = pgTable(
  'document_annotations',
  {
    ...annotationColumns(),
    issueId: uuid('issue_id'),
    carriedOn: boolean('carried_on').notNull().default(false),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'document_annotations_document_fkey',
      columns: [table.documentId],
      foreignColumns: [documents.id],
    }).onDelete('cascade'),
    versionFk: foreignKey({
      name: 'document_annotations_version_fkey',
      columns: [table.versionId],
      foreignColumns: [documentVersions.id],
    }).onDelete('set null'),
    carriedFromFk: foreignKey({
      name: 'document_annotations_carried_from_fkey',
      columns: [table.carriedFromId],
      foreignColumns: [table.id],
    }).onDelete('set null'),
    answerMessageFk: foreignKey({
      name: 'document_annotations_answer_message_fkey',
      columns: [table.answerMessageId],
      foreignColumns: [messages.id],
    }).onDelete('set null'),
    answerOnce: uniqueIndex('uniq_document_annotations_answer_message')
      .on(table.documentId, table.answerMessageId)
      .where(sql`${table.answerMessageId} IS NOT NULL`),
    numberUniq: uniqueIndex('uniq_document_annotations_number').on(table.documentId, table.number),
    carriedOnce: uniqueIndex('uniq_document_annotations_carried_from')
      .on(table.carriedFromId)
      .where(sql`${table.carriedFromId} IS NOT NULL AND NOT ${table.carryUndone}`),
    dueIdx: index('idx_document_annotations_due')
      .on(table.dueOn)
      .where(sql`${table.status} = 'open' AND ${table.assigneeUserId} IS NOT NULL AND ${table.dueOn} IS NOT NULL`),
    carriedFromOther: check(
      'document_annotations_carried_from_other',
      sql`${table.carriedFromId} IS NULL OR ${table.carriedFromId} <> ${table.id}`
    ),
    organizationIdx: index('idx_document_annotations_organization_id').on(table.organizationId),
    numberPositive: check('document_annotations_number_positive', sql`${table.number} >= 1`),
    pagePositive: check('document_annotations_page_positive', sql`${table.page} >= 1`),
    shapeKnown: check('document_annotations_shape_known', sql`${table.shape} IN (${list(ANNOTATION_SHAPES)})`),
    pointOnPage: check(
      'document_annotations_point_on_page',
      sql`${table.x} >= 0 AND ${table.x} <= 1 AND ${table.y} >= 0 AND ${table.y} <= 1`
    ),
    regionOnPage: check(
      'document_annotations_region_on_page',
      sql`(${table.shape} = 'point' AND ${table.w} IS NULL AND ${table.h} IS NULL) OR (${table.shape} = 'region' AND ${table.w} > 0 AND ${table.h} > 0 AND ${table.x} + ${table.w} <= 1.000001 AND ${table.y} + ${table.h} <= 1.000001) OR (${table.shape} IN ('line', 'path', 'polygon') AND ${table.w} IS NULL AND ${table.h} IS NULL)`
    ),
    pointsForMeasureShapes: check(
      'document_annotations_points_for_measure_shapes',
      sql`CASE WHEN ${table.shape} IN ('point', 'region') THEN ${table.points} IS NULL WHEN jsonb_typeof(${table.points}) = 'array' THEN jsonb_array_length(${table.points}) BETWEEN (CASE ${table.shape} WHEN 'polygon' THEN 3 ELSE 2 END) AND (CASE ${table.shape} WHEN 'line' THEN 2 ELSE ${sql.raw(String(MAX_MEASURE_POINTS))} END) AND NOT jsonb_path_exists(${table.points}, 'strict $[*] ? (@.type() != "array" || @.size() != 2 || @[0].type() != "number" || @[1].type() != "number" || @[0] < 0 || @[0] > 1 || @[1] < 0 || @[1] > 1)') ELSE false END`
    ),
    measureReading: check(
      'document_annotations_measure_reading',
      sql`${table.reading} IS NULL OR CASE WHEN ${table.shape} IN ('line', 'path', 'polygon') AND jsonb_typeof(${table.reading}) = 'object' AND jsonb_typeof(${table.reading} -> 'value') = 'number' AND jsonb_typeof(${table.reading} -> 'low') = 'number' AND jsonb_typeof(${table.reading} -> 'high') = 'number' THEN (${table.reading} ->> 'low')::double precision <= (${table.reading} ->> 'value')::double precision AND (${table.reading} ->> 'value')::double precision <= (${table.reading} ->> 'high')::double precision AND coalesce(${table.reading} ->> 'unit' IN ('m', 'm2'), false) AND ((${table.reading} ->> 'unit') = 'm2') = (${table.shape} = 'polygon') AND coalesce(${table.reading} ->> 'provenance' IN ('printed_figure', 'vector_verified', 'vector_estimated'), false) AND coalesce(${table.reading} ->> 'scaleState' IN ('verified', 'estimated', 'uncalibrated'), false) ELSE false END`
    ),
    kindKnown: check('document_annotations_kind_known', sql`${table.kind} IN (${list(ANNOTATION_KINDS)})`),
    authorKnown: check('document_annotations_author_known', sql`${table.authorKind} IN (${list(ANNOTATION_AUTHORS)})`),
    statusKnown: check('document_annotations_status_known', sql`${table.status} IN (${list(ANNOTATION_STATUSES)})`),
    onlyAgentProposes: check(
      'document_annotations_only_agent_proposes',
      sql`${table.status} <> 'proposed' OR ${table.authorKind} IN (${list(AGENT_KINDS)})`
    ),
    acceptanceComplete: check(
      'document_annotations_acceptance_complete',
      sql`(${table.acceptedBy} IS NULL) = (${table.acceptedAt} IS NULL)`
    ),
    agentNeedsAPerson: check(
      'document_annotations_agent_needs_a_person',
      sql`${table.authorKind} = 'person' OR ${table.status} IN ('proposed', 'dismissed') OR ${table.acceptedBy} IS NOT NULL OR ${table.kind} = 'change'`
    ),
    changeIsFound: check(
      'document_annotations_change_is_found',
      sql`(${table.kind} = 'change') = (${table.change} IS NOT NULL) AND (${table.kind} <> 'change' OR ${table.authorKind} <> 'person')`
    ),
    titleLength: check(
      'document_annotations_title_length',
      sql`${table.title} IS NULL OR char_length(btrim(${table.title})) BETWEEN 1 AND 120`
    ),
    sharedWithBounded: check('document_annotations_shared_with_bounded', sql`cardinality(${table.sharedWith}) <= 50`),
    doneComplete: check('document_annotations_done_complete', sql`(${table.doneBy} IS NULL) = (${table.doneAt} IS NULL)`),
    doneHowKnown: check(
      'document_annotations_done_how_known',
      sql`${table.doneHow} IS NULL OR (${table.doneAt} IS NOT NULL AND ${table.doneHow} IN (${list(DONE_HOWS)}))`
    ),
    doneWhileOpen: check('document_annotations_done_while_open', sql`${table.doneAt} IS NULL OR ${table.status} IN ('open', 'resolved')`),
    doneInBounded: check(
      'document_annotations_done_in_bounded',
      sql`${table.doneIn} IS NULL OR (${table.doneAt} IS NOT NULL AND char_length(btrim(${table.doneIn})) BETWEEN 1 AND 120)`
    ),
    sentAfterDone: check('document_annotations_sent_after_done', sql`${table.sentAt} IS NULL OR ${table.doneAt} IS NOT NULL`),
    changeShape: check('document_annotations_change_shape', sql`${table.change} IS NULL OR jsonb_typeof(${table.change}) = 'object'`),
    carryPlaceKnown: check('document_annotations_carry_place_known', sql`${table.carryPlace} IS NULL OR ${table.carryPlace} IN (${list(CARRY_PLACES)})`),
    carryBeforeShape: check('document_annotations_carry_before_shape', sql`${table.carryBefore} IS NULL OR jsonb_typeof(${table.carryBefore}) = 'object'`),
    closingComplete: check(
      'document_annotations_closing_complete',
      sql`(${table.status} IN ('resolved', 'dismissed')) = (${table.closedBy} IS NOT NULL) AND (${table.closedBy} IS NULL) = (${table.closedAt} IS NULL)`
    ),
    bodyLength: check('document_annotations_body_length', sql`char_length(btrim(${table.body})) BETWEEN 1 AND 2000`),
    basisLength: check(
      'document_annotations_basis_length',
      sql`${table.basis} IS NULL OR char_length(${table.basis}) BETWEEN 1 AND 300`
    ),
    delegationComplete: check(
      'document_annotations_delegation_complete',
      sql`(${table.delegatedBy} IS NULL) = (${table.delegatedAt} IS NULL)`
    ),
    delegatedWhileOpen: check(
      'document_annotations_delegated_while_open',
      sql`${table.delegatedBy} IS NULL OR ${table.status} = 'open'`
    ),
    mentionsBounded: check('document_annotations_mentions_bounded', mentionsBounded(table.mentions)),
    findingGroupIdx: index('idx_document_annotations_finding_group')
      .on(table.organizationId, table.findingGroupId)
      .where(sql`${table.findingGroupId} IS NOT NULL`),
    findingKnown: check(
      'document_annotations_finding_known',
      sql`${table.finding} IS NULL OR ${table.finding} IN (${list(FINDING_STATES)})`
    ),
    findingOnAPlace: check(
      'document_annotations_finding_on_a_place',
      sql`${table.finding} IS NULL OR ${table.shape} IN ('point', 'region')`
    ),
    notReadIsAnArea: check(
      'document_annotations_not_read_is_an_area',
      sql`${table.finding} IS DISTINCT FROM 'not_read' OR ${table.shape} = 'region'`
    ),
    findingGrouped: check(
      'document_annotations_finding_grouped',
      sql`(${table.finding} IS NULL) = (${table.findingGroupId} IS NULL)`
    ),
    setAsideIdx: index('idx_document_annotations_set_aside')
      .on(table.organizationId, table.documentId)
      .where(sql`${table.setAsideReason} IS NOT NULL`),
    setAsideReasonKnown: check(
      'document_annotations_set_aside_reason_known',
      sql`${table.setAsideReason} IS NULL OR ${table.setAsideReason} IN (${list(SET_ASIDE_REASONS)})`
    ),
    setAsideClosesAFinding: check(
      'document_annotations_set_aside_closes_a_finding',
      sql`${table.setAsideReason} IS NULL OR (${table.status} = 'dismissed' AND ${table.finding} IS NOT NULL)`
    ),
    setAsideNoteWithReason: check(
      'document_annotations_set_aside_note_with_reason',
      sql`${table.setAsideNote} IS NULL OR (${table.setAsideReason} IS NOT NULL AND char_length(btrim(${table.setAsideNote})) BETWEEN 1 AND 200)`
    ),
    anchorKnown: check('document_annotations_anchor_known', sql`${table.anchor} IN (${list(ANNOTATION_ANCHORS)})`),
    viewIsAPin: check(
      'document_annotations_view_is_a_pin',
      sql`${table.anchor} <> 'view' OR (${table.page} = 1 AND ${table.shape} = 'point')`
    ),
    passageIsAPin: check(
      'document_annotations_passage_is_a_pin',
      sql`${table.anchor} <> 'passage' OR (${table.page} = 1 AND ${table.shape} = 'point' AND ${table.finding} IS NULL)`
    ),
    passageQuoted: check(
      'document_annotations_passage_quoted',
      sql`(${table.anchor} = 'passage') = (${table.passageExact} IS NOT NULL) AND (${table.passageExact} IS NOT NULL OR (${table.passagePrefix} IS NULL AND ${table.passageSuffix} IS NULL))`
    ),
    passageLength: check(
      'document_annotations_passage_length',
      sql`(${table.passageExact} IS NULL OR char_length(${table.passageExact}) BETWEEN 1 AND ${sql.raw(String(MAX_PASSAGE_CHARS))}) AND (${table.passagePrefix} IS NULL OR char_length(${table.passagePrefix}) <= ${sql.raw(String(PASSAGE_CONTEXT_CHARS))}) AND (${table.passageSuffix} IS NULL OR char_length(${table.passageSuffix}) <= ${sql.raw(String(PASSAGE_CONTEXT_CHARS))})`
    ),
    importComplete: check(
      'document_annotations_import_complete',
      sql`(${table.sourceTopicGuid} IS NULL) = (${table.importId} IS NULL)`
    ),
    markSourceAuthorLength: check(
      'document_annotations_source_author_length',
      sql`${table.sourceAuthor} IS NULL OR char_length(${table.sourceAuthor}) BETWEEN 1 AND 255`
    ),
    sourceWordsList: check('document_annotations_source_words_list', sql`${table.sourceWords} IS NULL OR jsonb_typeof(${table.sourceWords}) = 'array'`),
    importFk: foreignKey({
      name: 'document_annotations_import_fk',
      columns: [table.importId],
      foreignColumns: [bcfImports.id],
    }),
    sourceTopicUniq: uniqueIndex('uniq_document_annotations_source_topic')
      .on(table.documentId, table.sourceTopicGuid)
      .where(sql`${table.sourceTopicGuid} IS NOT NULL`),
    importIdx: index('idx_document_annotations_import').on(table.importId).where(sql`${table.importId} IS NOT NULL`),
    issueFk: foreignKey({
      name: 'document_annotations_issue_fk',
      columns: [table.issueId],
      foreignColumns: [projectIssues.id],
    }).onDelete('set null'),
    issueIdx: index('idx_document_annotations_issue').on(table.issueId).where(sql`${table.issueId} IS NOT NULL`),
    issueOnePlace: uniqueIndex('uniq_document_annotations_issue_place')
      .on(table.issueId)
      .where(sql`${table.issueId} IS NOT NULL AND NOT ${table.carriedOn}`),
    nobodySettles: check(
      'document_annotations_nobody_settles',
      sql`${table.issueId} IS NULL OR (${table.kind} <> 'change' AND ${table.shape} NOT IN (${list(MEASURE_SHAPES)}))`
    ),
    subjectOnAFinding: check(
      'document_annotations_subject_on_a_finding',
      sql`${table.findingSubject} IS NULL OR (${table.finding} IS NOT NULL AND char_length(btrim(${table.findingSubject})) BETWEEN 1 AND 120)`
    ),
  })
)

export type DocumentAnnotationRow = Omit<typeof documentAnnotations.$inferSelect, 'issueId' | 'carriedOn'>

export const annotationItems = pgView('annotation_items', annotationColumns()).existing()

export const annotationItemColumns = getViewSelectedFields(annotationItems)

/** The rows an Anmerkungen list shows and counts: neither a measurement nor a change a comparison wrote. */
export const anmerkungRows = () =>
  and(ne(annotationItems.kind, 'change'), notInArray(annotationItems.shape, [...MEASURE_SHAPES]))

/** The highest Anmerkung number a document gave, or keeps as its floor: numbers below it are never given again. */
const highestAnmerkungNumber = (documentId: string) =>
  sql<number | string | null>`greatest(max(${documentAnnotations.number}) filter (where ${documentAnnotations.number} < ${CHANGE_NUMBERS_FROM}), (${floorOf([documentId])}))`

export const numbersTakenOf = (documentId: string) => ({
  anmerkung: highestAnmerkungNumber(documentId),
  change: sql<number | string | null>`max(${documentAnnotations.number}) filter (where ${documentAnnotations.number} >= ${CHANGE_NUMBERS_FROM})`,
  anmerkungen: sql<number | string>`count(*) filter (where ${documentAnnotations.kind} <> 'change')`,
  changes: sql<number | string>`count(*) filter (where ${documentAnnotations.kind} = 'change')`,
})

const annotationReplyColumns = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: text('organization_id').notNull(),
  annotationId: uuid('annotation_id').notNull(),
  authorKind: text('author_kind').$type<AnnotationAuthor>().notNull(),
  body: text('body').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  addressesAgent: boolean('addresses_agent').notNull().default(false),
  mentions: jsonb('mentions').$type<MarkMention[]>().notNull().default([]),
  editedAt: timestamp('edited_at', { withTimezone: true }),
  sourceCommentGuid: uuid('source_comment_guid'),
  importId: uuid('import_id'),
  importedBy: text('imported_by'),
  sourceAuthor: text('source_author'),
  sourceDate: timestamp('source_date', { withTimezone: true }),
})

export const documentAnnotationReplies = pgTable(
  'document_annotation_replies',
  annotationReplyColumns(),
  (table) => ({
    annotationFk: foreignKey({
      name: 'document_annotation_replies_annotation_fkey',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('cascade'),
    annotationIdx: index('idx_document_annotation_replies_annotation').on(table.annotationId, table.createdAt),
    organizationIdx: index('idx_document_annotation_replies_organization_id').on(table.organizationId),
    authorKnown: check(
      'document_annotation_replies_author_known',
      sql`${table.authorKind} IN (${list(ANNOTATION_AUTHORS)})`
    ),
    bodyLength: check(
      'document_annotation_replies_body_length',
      sql`char_length(btrim(${table.body})) BETWEEN 1 AND 2000`
    ),
    mentionsBounded: check('document_annotation_replies_mentions_bounded', mentionsBounded(table.mentions)),
    importComplete: check(
      'document_annotation_replies_import_complete',
      sql`(${table.sourceCommentGuid} IS NULL) = (${table.importedBy} IS NULL) AND (${table.importId} IS NULL OR ${table.importedBy} IS NOT NULL) AND (${table.sourceDate} IS NULL OR ${table.importedBy} IS NOT NULL) AND (${table.sourceAuthor} IS NULL OR ${table.importedBy} IS NOT NULL)`
    ),
    sourceAuthorLength: check(
      'document_annotation_replies_source_author_length',
      sql`${table.sourceAuthor} IS NULL OR char_length(${table.sourceAuthor}) BETWEEN 1 AND 255`
    ),
    importFk: foreignKey({
      name: 'document_annotation_replies_import_fk',
      columns: [table.importId],
      foreignColumns: [bcfImports.id],
    }),
    sourceCommentUniq: uniqueIndex('uniq_document_annotation_replies_source_comment')
      .on(table.annotationId, table.sourceCommentGuid)
      .where(sql`${table.sourceCommentGuid} IS NOT NULL`),
    editedAfterCreated: check(
      'document_annotation_replies_edited_after_created',
      sql`${table.editedAt} IS NULL OR ${table.editedAt} >= ${table.createdAt}`
    ),
  })
)

export type DocumentAnnotationReplyRow = typeof documentAnnotationReplies.$inferSelect

export const annotationItemReplies = pgView('annotation_item_replies', annotationReplyColumns()).existing()

export const pilotiWakes = pgTable(
  'agent_wakes',
  {
    id: uuid('id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    annotationId: uuid('annotation_id').notNull(),
    triggerKind: text('trigger_kind').$type<AgentWakeTrigger>().notNull(),
    eventId: text('event_id').notNull(),
    actorUserId: text('actor_user_id').notNull(),
    status: text('status').$type<AgentWakeStatus>().notNull().default('queued'),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (table) => ({
    annotationFk: foreignKey({
      name: 'agent_wakes_annotation_fkey',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('cascade'),
    annotationIdx: index('idx_agent_wakes_annotation_created').on(table.annotationId, table.createdAt),
    documentIdx: index('idx_agent_wakes_document_annotation_created').on(
      table.documentId,
      table.annotationId,
      table.createdAt.desc()
    ),
    actorIdx: index('idx_agent_wakes_actor_created').on(table.organizationId, table.actorUserId, table.createdAt),
    triggerKnown: check('agent_wakes_trigger_known', sql`${table.triggerKind} IN (${list(AGENT_WAKE_TRIGGERS)})`),
    statusKnown: check('agent_wakes_status_known', sql`${table.status} IN (${list(AGENT_WAKE_STATUSES)})`),
    reasonWhenNotStarted: check(
      'agent_wakes_reason_when_not_started',
      sql`(${table.status} IN ('suppressed', 'refused', 'failed')) = (${table.reason} IS NOT NULL)`
    ),
    reasonLength: check(
      'agent_wakes_reason_length',
      sql`${table.reason} IS NULL OR char_length(${table.reason}) BETWEEN 1 AND 500`
    ),
    settledWhenNotQueued: check(
      'agent_wakes_settled_when_not_queued',
      sql`(${table.status} = 'queued') = (${table.settledAt} IS NULL)`
    ),
    endedWhenFinal: check(
      'agent_wakes_ended_when_final',
      sql`(${table.status} IN ('queued', 'started')) = (${table.endedAt} IS NULL)`
    ),
  })
)

export type AgentWakeRow = typeof pilotiWakes.$inferSelect
