import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, index, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { documentAnnotations } from './document-annotations'
import { documents } from './documents'
import { drawingReviews } from './drawing-reviews'

/** A review meeting walking a set of sheets (ADR-0212). Running while `endedAt` is null. */
export const reviewMeetings = pgTable(
  'review_meetings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    documentIds: uuid('document_ids').array().notNull(),
    startedBy: text('started_by').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedBy: text('ended_by'),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'review_meetings_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    tenantKey: unique('review_meetings_tenant_key').on(table.id, table.organizationId),
    endingComplete: check('review_meetings_ending_complete', sql`(${table.endedBy} IS NULL) = (${table.endedAt} IS NULL)`),
    setBounded: check('review_meetings_set_bounded', sql`cardinality(${table.documentIds}) BETWEEN 1 AND 50`),
    setHoldsStart: check('review_meetings_set_holds_start', sql`${table.documentId} = ANY (${table.documentIds})`),
    runningOnce: uniqueIndex('uniq_review_meetings_running').on(table.documentId).where(sql`${table.endedAt} IS NULL`),
    sheetsIdx: index('idx_review_meetings_sheets').using('gin', table.documentIds),
    organizationIdx: index('idx_review_meetings_organization').on(table.organizationId, table.startedAt.desc()),
  })
)
export type ReviewMeetingRow = typeof reviewMeetings.$inferSelect

export const reviewMeetingPeople = pgTable(
  'review_meeting_people',
  {
    meetingId: uuid('meeting_id').notNull(),
    organizationId: text('organization_id').notNull(),
    personId: text('person_id').notNull(),
    name: text('name').notNull(),
    label: text('label'),
    external: boolean('external').notNull().default(false),
    present: boolean('present').notNull().default(true),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.meetingId, table.personId] }),
    meetingFk: foreignKey({
      name: 'review_meeting_people_meeting_fk',
      columns: [table.meetingId, table.organizationId],
      foreignColumns: [reviewMeetings.id, reviewMeetings.organizationId],
    }).onDelete('cascade'),
    nameBounded: check('review_meeting_people_name_bounded', sql`char_length(btrim(${table.name})) BETWEEN 1 AND 120`),
    labelBounded: check(
      'review_meeting_people_label_bounded',
      sql`${table.label} IS NULL OR char_length(btrim(${table.label})) BETWEEN 1 AND 40`
    ),
    organizationIdx: index('idx_review_meeting_people_organization').on(table.organizationId),
  })
)
export type ReviewMeetingPersonRow = typeof reviewMeetingPeople.$inferSelect

export const reviewMeetingRecords = pgTable(
  'review_meeting_records',
  {
    meetingId: uuid('meeting_id').notNull(),
    organizationId: text('organization_id').notNull(),
    annotationId: uuid('annotation_id').notNull(),
    documentId: uuid('document_id').notNull(),
    decision: text('decision'),
    assigneeId: text('assignee_id'),
    dueOn: date('due_on', { mode: 'string' }),
    closed: boolean('closed').notNull().default(false),
    recordedBy: text('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.meetingId, table.annotationId] }),
    meetingFk: foreignKey({
      name: 'review_meeting_records_meeting_fk',
      columns: [table.meetingId, table.organizationId],
      foreignColumns: [reviewMeetings.id, reviewMeetings.organizationId],
    }).onDelete('cascade'),
    annotationFk: foreignKey({
      name: 'review_meeting_records_annotation_fk',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('cascade'),
    decisionBounded: check(
      'review_meeting_records_decision_bounded',
      sql`${table.decision} IS NULL OR char_length(btrim(${table.decision})) BETWEEN 1 AND 2000`
    ),
    documentIdx: index('idx_review_meeting_records_document').on(table.organizationId, table.documentId),
    annotationIdx: index('idx_review_meeting_records_annotation').on(table.annotationId),
  })
)
export type ReviewMeetingRecordRow = typeof reviewMeetingRecords.$inferSelect

export const reviewMinutes = pgTable(
  'review_minutes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    reviewId: uuid('review_id'),
    meetingId: uuid('meeting_id'),
    asOf: timestamp('as_of', { withTimezone: true }).notNull(),
    content: jsonb('content').$type<Record<string, unknown>>().notNull(),
    distribution: text('distribution').array().notNull().default(sql`'{}'::text[]`),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentBy: text('sent_by'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'review_minutes_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    reviewFk: foreignKey({
      name: 'review_minutes_review_fk',
      columns: [table.reviewId],
      foreignColumns: [drawingReviews.id],
    }).onDelete('set null'),
    meetingFk: foreignKey({
      name: 'review_minutes_meeting_fk',
      columns: [table.meetingId],
      foreignColumns: [reviewMeetings.id],
    }).onDelete('set null'),
    sendingComplete: check('review_minutes_sending_complete', sql`(${table.sentBy} IS NULL) = (${table.sentAt} IS NULL)`),
    contentShape: check('review_minutes_content_shape', sql`jsonb_typeof(${table.content}) = 'object'`),
    distributionBounded: check('review_minutes_distribution_bounded', sql`cardinality(${table.distribution}) <= 60`),
    documentIdx: index('idx_review_minutes_document').on(table.organizationId, table.documentId, table.createdAt.desc()),
  })
)
export type ReviewMinutesRow = typeof reviewMinutes.$inferSelect
