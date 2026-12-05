import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { REVIEW_RESPONSES, REVIEW_ROLES, type ReviewResponse, type ReviewRole } from '@/lib/drawing-reviews/roles'
import { documentAnnotations } from './document-annotations'
import { documentVersions } from './document-versions'
import { documents } from './documents'

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '))

/** One review round on one drawing (ADR-0210). At most one is open per document. */
export const drawingReviews = pgTable(
  'drawing_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id'),
    dueOn: date('due_on', { mode: 'string' }),
    /** "Focus on shafts and wall openings": what the one who started the round says to everyone in it. */
    note: text('note'),
    startedBy: text('started_by').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    closedBy: text('closed_by'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'drawing_reviews_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    versionFk: foreignKey({
      name: 'drawing_reviews_version_fk',
      columns: [table.versionId],
      foreignColumns: [documentVersions.id],
    }).onDelete('set null'),
    tenantKey: unique('drawing_reviews_tenant_key').on(table.id, table.organizationId),
    closingComplete: check('drawing_reviews_closing_complete', sql`(${table.closedBy} IS NULL) = (${table.closedAt} IS NULL)`),
    noteBounded: check('drawing_reviews_note_bounded', sql`${table.note} IS NULL OR char_length(btrim(${table.note})) BETWEEN 1 AND 2000`),
    openOnce: uniqueIndex('uniq_drawing_reviews_open').on(table.documentId).where(sql`${table.closedAt} IS NULL`),
    documentIdx: index('idx_drawing_reviews_document').on(table.organizationId, table.documentId),
  })
)
export type DrawingReviewRow = typeof drawingReviews.$inferSelect

export const drawingReviewPeople = pgTable(
  'drawing_review_people',
  {
    reviewId: uuid('review_id').notNull(),
    organizationId: text('organization_id').notNull(),
    personId: text('person_id').notNull(),
    name: text('name').notNull(),
    role: text('role').$type<ReviewRole>().notNull(),
    label: text('label'),
    external: boolean('external').notNull().default(false),
    response: text('response').$type<ReviewResponse>(),
    responseNote: text('response_note'),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    addedBy: text('added_by').notNull(),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.reviewId, table.personId] }),
    reviewFk: foreignKey({
      name: 'drawing_review_people_review_fk',
      columns: [table.reviewId, table.organizationId],
      foreignColumns: [drawingReviews.id, drawingReviews.organizationId],
    }).onDelete('cascade'),
    roleKnown: check('drawing_review_people_role_known', sql`${table.role} IN (${list(REVIEW_ROLES)})`),
    nameBounded: check('drawing_review_people_name_bounded', sql`char_length(btrim(${table.name})) BETWEEN 1 AND 120`),
    labelBounded: check(
      'drawing_review_people_label_bounded',
      sql`${table.label} IS NULL OR char_length(btrim(${table.label})) BETWEEN 1 AND 40`
    ),
    responseKnown: check(
      'drawing_review_people_response_known',
      sql`${table.response} IS NULL OR ${table.response} IN (${list(REVIEW_RESPONSES)})`
    ),
    responseComplete: check(
      'drawing_review_people_response_complete',
      sql`(${table.response} IS NULL) = (${table.respondedAt} IS NULL)`
    ),
    responseNoteBounded: check(
      'drawing_review_people_response_note_bounded',
      sql`${table.responseNote} IS NULL OR (${table.response} IS NOT NULL AND char_length(btrim(${table.responseNote})) BETWEEN 1 AND 2000)`
    ),
    responseByResponder: check(
      'drawing_review_people_response_by_responder',
      sql`${table.response} IS NULL OR ${table.role} = 'responds'`
    ),
    personIdx: index('idx_drawing_review_people_person').on(table.organizationId, table.personId),
  })
)
export type DrawingReviewPersonRow = typeof drawingReviewPeople.$inferSelect

export const annotationNotes = pgTable(
  'annotation_notes',
  {
    annotationId: uuid('annotation_id').notNull(),
    organizationId: text('organization_id').notNull(),
    personId: text('person_id').notNull(),
    notedAt: timestamp('noted_at', { withTimezone: true }).notNull().defaultNow(),
    /** Set when the note was one of many noted at once (migration 0301). */
    bulkNoteId: uuid('bulk_note_id'),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.annotationId, table.personId] }),
    annotationFk: foreignKey({
      name: 'annotation_notes_annotation_fk',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('cascade'),
    organizationIdx: index('idx_annotation_notes_organization').on(table.organizationId),
  })
)
export type AnnotationNoteRow = typeof annotationNotes.$inferSelect

export const reviewVisits = pgTable(
  'review_visits',
  {
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    personId: text('person_id').notNull(),
    visitedAt: timestamp('visited_at', { withTimezone: true }).notNull().defaultNow(),
    previousAt: timestamp('previous_at', { withTimezone: true }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.documentId, table.personId] }),
    documentFk: foreignKey({
      name: 'review_visits_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    organizationIdx: index('idx_review_visits_organization').on(table.organizationId),
  })
)

export const reviewGuests = pgTable(
  'review_guests',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    name: text('name').notNull(),
    email: text('email'),
    company: text('company'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    idShape: check('review_guests_id_shape', sql`${table.id} ~ '^guest_[0-9a-f-]{36}$'`),
    nameBounded: check('review_guests_name_bounded', sql`char_length(btrim(${table.name})) BETWEEN 1 AND 120`),
    emailBounded: check('review_guests_email_bounded', sql`${table.email} IS NULL OR char_length(${table.email}) BETWEEN 3 AND 320`),
    companyBounded: check(
      'review_guests_company_bounded',
      sql`${table.company} IS NULL OR char_length(btrim(${table.company})) BETWEEN 1 AND 120`
    ),
    organizationIdx: index('idx_review_guests_organization').on(table.organizationId),
    tenantKey: unique('review_guests_tenant_key').on(table.id, table.organizationId),
    emailUniq: uniqueIndex('uniq_review_guests_email').on(table.organizationId, sql`lower(${table.email})`).where(sql`${table.email} IS NOT NULL`),
  })
)
export type ReviewGuestRow = typeof reviewGuests.$inferSelect
