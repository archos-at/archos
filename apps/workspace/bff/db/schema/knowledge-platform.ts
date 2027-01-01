import { bigint, boolean, date, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type {
  ApprovalDecisionSource,
  ApprovalRole,
  ChangeRequestApproval,
  ChangeRequestOrigin,
  CoverageLevel,
  ChangeRequestStatus,
  IndexRunState,
  PersonDecisionSource,
  ReleaseAction,
  ReleaseMoveSource,
  ReleaseChannel,
  BindingMode,
  RelationEndType,
  RelationTransition,
  RelationType,
  ReviewDecision,
  ReviewDecisionSource,
  SecondReviewDecision,
  SecondReviewState,
  TerritoryKind,
} from '@/lib/base-knowledge/wire/vocab'
import type { CitedPassage, FetchSourceOrigin, ReaderDoubt } from './knowledge-records'

export interface TerritoryParent {
  id: string
  validFrom?: string | null
  validTo?: string | null
}

export interface RelationAnchor {
  from?: string
  to?: string
}

export const knowledgeTerritoryRevisions = pgTable('knowledge_territory_revisions', {
  revisionId: uuid('revision_id').primaryKey(),
  recordId: text('record_id').notNull(),
  organizationId: text('organization_id'),
  kind: text('kind').$type<TerritoryKind>().notNull(),
  name: text('name').notNull(),
  parents: jsonb('parents').$type<TerritoryParent[]>().notNull().default([]),
  parentIds: text('parent_ids').array().notNull().default([]),
  datedParents: jsonb('dated_parents').$type<TerritoryParent[]>().notNull().default([]),
  aliases: jsonb('aliases').$type<Record<string, string>>().notNull().default({}),
  validFrom: date('valid_from'),
  validTo: date('valid_to'),
  coverageLevel: text('coverage_level').$type<CoverageLevel>(),
  municipalLaw: boolean('municipal_law'),
  zone: text('zone'),
})

export const knowledgeRelationRevisions = pgTable('knowledge_relation_revisions', {
  revisionId: uuid('revision_id').primaryKey(),
  recordId: text('record_id').notNull(),
  organizationId: text('organization_id'),
  relationType: text('relation_type').$type<RelationType>().notNull(),
  mode: text('mode').$type<BindingMode>(),
  fromId: text('from_id').notNull(),
  fromType: text('from_type').$type<RelationEndType>().notNull(),
  toId: text('to_id').notNull(),
  toType: text('to_type').$type<RelationEndType>().notNull(),
  anchors: jsonb('anchors').$type<RelationAnchor[]>().notNull().default([]),
  provision: text('provision'),
  validFrom: date('valid_from'),
  validTo: date('valid_to'),
  transition: jsonb('transition').$type<RelationTransition>(),
})

export const knowledgeAuthorityRevisions = pgTable('knowledge_authority_revisions', {
  revisionId: uuid('revision_id').primaryKey(),
  recordId: text('record_id').notNull(),
  organizationId: text('organization_id'),
  name: text('name').notNull(),
  functionCodes: text('function_codes').array().notNull().default([]),
  seatTerritoryId: text('seat_territory_id').notNull(),
  competenceTerritoryIds: text('competence_territory_ids').array().notNull(),
  identifiers: jsonb('identifiers').$type<Record<string, string>>().notNull().default({}),
})

export const knowledgeChangeRequests = pgTable('knowledge_change_requests', {
  id: uuid('id').primaryKey(),
  title: text('title').notNull(),
  countryId: text('country_id').notNull(),
  status: text('status').$type<ChangeRequestStatus>().notNull().default('draft'),
  baseReleaseSeq: bigint('base_release_seq', { mode: 'number' }).notNull().default(0),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  origin: text('origin').$type<ChangeRequestOrigin>().notNull().default('operator'),
  sourceRecordId: text('source_record_id'),
  monitorFinding: jsonb('monitor_finding').$type<Record<string, unknown>>(),
  approval: text('approval').$type<ChangeRequestApproval>().notNull().default('four_eyes'),
  secondReview: text('second_review').$type<SecondReviewState>(),
  secondReviewBy: text('second_review_by'),
  secondReviewAt: timestamp('second_review_at', { withTimezone: true }),
  carriedFrom: jsonb('carried_from').$type<CarriedFrom>(),
})

export interface CarriedFrom {
  sha256: string
  sourceDeployment: string
  sourceSeq: number
  promotion: string
}

export const knowledgeReviewDecisions = pgTable('knowledge_review_decisions', {
  id: uuid('id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull(),
  revisionId: uuid('revision_id').notNull(),
  claimPath: text('claim_path').notNull(),
  decision: text('decision').$type<ReviewDecision>().notNull(),
  note: text('note'),
  reviewer: text('reviewer').notNull(),
  decisionSource: text('decision_source').$type<ReviewDecisionSource>(),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
  sourceChecked: boolean('source_checked').notNull().default(false),
})

export const knowledgeCitationCaptures = pgTable('knowledge_citation_captures', {
  id: uuid('id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull(),
  basis: text('basis').$type<'fetched' | 'operator_supplied'>().notNull(),
  sourceId: text('source_id'),
  sourceOrigin: text('source_origin').$type<FetchSourceOrigin>(),
  sourceRevisionId: uuid('source_revision_id'),
  url: text('url').notNull(),
  finalUrl: text('final_url'),
  contentType: text('content_type'),
  sha256: text('sha256').notNull(),
  byteSize: integer('byte_size').notNull(),
  text: text('text'),
  note: text('note'),
  retrievedAt: timestamp('retrieved_at', { withTimezone: true }).notNull(),
  createdBy: text('created_by').notNull(),
  viaClient: text('via_client'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const knowledgeApprovals = pgTable('knowledge_approvals', {
  id: uuid('id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull(),
  approver: text('approver').notNull(),
  role: text('role').$type<ApprovalRole>().notNull(),
  decisionSource: text('decision_source').$type<ApprovalDecisionSource>().notNull(),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
  overrideReason: text('override_reason'),
})

export const knowledgeSecondReviews = pgTable('knowledge_second_reviews', {
  id: uuid('id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull(),
  role: text('role').$type<ApprovalRole>().notNull(),
  decision: text('decision').$type<SecondReviewDecision>().notNull(),
  reviewer: text('reviewer').notNull(),
  decisionSource: text('decision_source').$type<PersonDecisionSource>().notNull(),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
})

export const knowledgeSourceComparisons = pgTable('knowledge_source_comparisons', {
  id: uuid('id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull(),
  revisionId: uuid('revision_id').notNull(),
  captureId: uuid('capture_id'),
  sourceId: text('source_id').notNull(),
  sourceRevisionId: uuid('source_revision_id'),
  url: text('url').notNull(),
  sha256: text('sha256').notNull(),
  passages: jsonb('passages').$type<CitedPassage[]>().notNull(),
  comparedAt: timestamp('compared_at', { withTimezone: true }).notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const knowledgeSourceReadings = pgTable('knowledge_source_readings', {
  revisionId: uuid('revision_id').notNull(),
  changeRequestId: uuid('change_request_id').notNull(),
  contentSha256: text('content_sha256').notNull(),
  verdict: text('verdict').$type<'follows' | 'doubt'>().notNull(),
  doubts: jsonb('doubts').$type<ReaderDoubt[]>().notNull(),
  model: text('model').notNull(),
  traceId: text('trace_id'),
  createdBy: text('created_by').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.revisionId, table.contentSha256, table.verdict] })])

export const knowledgeReleaseMoves = pgTable('knowledge_release_moves', {
  seq: bigint('seq', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  recordId: text('record_id').notNull(),
  channel: text('channel').$type<ReleaseChannel>().notNull(),
  action: text('action').$type<ReleaseAction>().notNull(),
  fromRevisionId: uuid('from_revision_id'),
  toRevisionId: uuid('to_revision_id'),
  changeRequestId: uuid('change_request_id').notNull(),
  releasedBy: text('released_by').notNull(),
  decisionSource: text('decision_source').$type<ReleaseMoveSource>().notNull(),
  releasedAt: timestamp('released_at', { withTimezone: true }).notNull().defaultNow(),
  reason: text('reason'),
})

export const knowledgeIndexRuns = pgTable('knowledge_index_runs', {
  id: uuid('id').primaryKey(),
  revisionId: uuid('revision_id').notNull(),
  corpusFile: text('corpus_file').notNull(),
  changeRequestId: uuid('change_request_id').notNull(),
  state: text('state').$type<IndexRunState>().notNull().default('requested'),
  failure: text('failure'),
  handedAt: timestamp('handed_at', { withTimezone: true }),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const organizationCountries = pgTable(
  'organization_countries',
  {
    organizationId: text('organization_id').notNull(),
    countryId: text('country_id').notNull(),
    entitledBy: text('entitled_by').notNull(),
    decisionSource: text('decision_source').$type<PersonDecisionSource>().notNull(),
    entitledAt: timestamp('entitled_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ name: 'organization_countries_pkey', columns: [table.organizationId, table.countryId] })]
)
