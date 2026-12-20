import 'server-only'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { documentVersions } from '@/lib/db/schema/document-versions'
import {
  annotationNotes,
  drawingReviewPeople,
  drawingReviews,
  reviewVisits,
  type DrawingReviewPersonRow,
  type DrawingReviewRow,
} from '@/lib/db/schema/drawing-reviews'
import { annotationBulkNotes, type AnnotationBulkNoteRow, type BulkGroup } from '@/lib/db/schema/revision-comparisons'
import { withTenant } from '@/lib/db/tenant-context'
import type { ReviewResponse, ReviewRole } from './roles'

export interface ReviewRecord extends DrawingReviewRow {
  revisionNumber: number | null
  people: DrawingReviewPersonRow[]
}

export interface ReviewPersonValues {
  personId: string
  name: string
  role: ReviewRole
  label: string | null
  external: boolean
}

async function withPeople(organizationId: string, rows: { review: DrawingReviewRow; revisionNumber: number | null }[]): Promise<ReviewRecord[]> {
  if (rows.length === 0) return []
  const people = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(drawingReviewPeople)
      .where(
        and(
          eq(drawingReviewPeople.organizationId, organizationId),
          inArray(
            drawingReviewPeople.reviewId,
            rows.map(({ review }) => review.id)
          )
        )
      )
      .orderBy(drawingReviewPeople.addedAt)
  )
  return rows.map(({ review, revisionNumber }) => ({
    ...review,
    revisionNumber: revisionNumber === null ? null : Number(revisionNumber),
    people: people.filter((person) => person.reviewId === review.id),
  }))
}

export async function findReview(organizationId: string, documentId: string): Promise<ReviewRecord | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ review: drawingReviews, revisionNumber: documentVersions.versionNumber })
      .from(drawingReviews)
      .leftJoin(documentVersions, eq(documentVersions.id, drawingReviews.versionId))
      .where(and(eq(drawingReviews.organizationId, organizationId), eq(drawingReviews.documentId, documentId)))
      .orderBy(sql`${drawingReviews.closedAt} IS NULL DESC`, desc(drawingReviews.startedAt))
      .limit(1)
  )
  const [record] = await withPeople(organizationId, rows)
  return record ?? null
}

export async function listReviews(organizationId: string, documentId: string): Promise<ReviewRecord[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ review: drawingReviews, revisionNumber: documentVersions.versionNumber })
      .from(drawingReviews)
      .leftJoin(documentVersions, eq(documentVersions.id, drawingReviews.versionId))
      .where(and(eq(drawingReviews.organizationId, organizationId), eq(drawingReviews.documentId, documentId)))
      .orderBy(desc(drawingReviews.startedAt))
      .limit(100)
  )
  return withPeople(organizationId, rows)
}

export async function insertReview(input: {
  organizationId: string
  documentId: string
  versionId: string | null
  dueOn: string | null
  note: string | null
  startedBy: string
  people: readonly ReviewPersonValues[]
}): Promise<string | null> {
  return withTenant({ organizationId: input.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const [review] = await tx
        .insert(drawingReviews)
        .values({
          organizationId: input.organizationId,
          documentId: input.documentId,
          versionId: input.versionId,
          dueOn: input.dueOn,
          note: input.note,
          startedBy: input.startedBy,
        })
        .onConflictDoNothing()
        .returning({ id: drawingReviews.id })
      if (!review) return null
      if (input.people.length > 0) {
        await tx.insert(drawingReviewPeople).values(
          input.people.map((person) => ({
            ...person,
            reviewId: review.id,
            organizationId: input.organizationId,
            addedBy: input.startedBy,
          }))
        )
      }
      return review.id
    })
  )
}

export async function updateReview(input: {
  organizationId: string
  reviewId: string
  dueOn?: string | null
  note?: string | null
  people?: readonly ReviewPersonValues[]
  close?: { by: string; at: Date }
  by: string
}): Promise<boolean> {
  return withTenant({ organizationId: input.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const fields = {
        ...(input.dueOn !== undefined && { dueOn: input.dueOn }),
        ...(input.note !== undefined && { note: input.note }),
        ...(input.close && { closedBy: input.close.by, closedAt: input.close.at }),
      }
      const where = and(
        eq(drawingReviews.organizationId, input.organizationId),
        eq(drawingReviews.id, input.reviewId),
        isNull(drawingReviews.closedAt)
      )
      const [review] =
        Object.keys(fields).length > 0
          ? await tx.update(drawingReviews).set(fields).where(where).returning({ id: drawingReviews.id })
          : await tx.select({ id: drawingReviews.id }).from(drawingReviews).where(where)
      if (!review) return false
      if (input.people) {
        const kept = input.people.map((person) => person.personId)
        const current = await tx
          .select()
          .from(drawingReviewPeople)
          .where(and(eq(drawingReviewPeople.organizationId, input.organizationId), eq(drawingReviewPeople.reviewId, review.id)))
        const gone = current.filter((person) => !kept.includes(person.personId)).map((person) => person.personId)
        if (gone.length > 0) {
          await tx
            .delete(drawingReviewPeople)
            .where(
              and(
                eq(drawingReviewPeople.organizationId, input.organizationId),
                eq(drawingReviewPeople.reviewId, review.id),
                inArray(drawingReviewPeople.personId, gone)
              )
            )
        }
        for (const person of input.people) {
          const was = current.find((row) => row.personId === person.personId)
          const keepsResponse = was?.role === 'responds' && person.role === 'responds'
          await tx
            .insert(drawingReviewPeople)
            .values({ ...person, reviewId: review.id, organizationId: input.organizationId, addedBy: input.by })
            .onConflictDoUpdate({
              target: [drawingReviewPeople.reviewId, drawingReviewPeople.personId],
              set: {
                name: person.name,
                role: person.role,
                label: person.label,
                external: person.external,
                ...(keepsResponse ? {} : { response: null, responseNote: null, respondedAt: null }),
              },
            })
        }
      }
      return true
    })
  )
}

/** Adds one person to an open round and leaves everyone already in it as they are. */
export async function joinReview(input: { organizationId: string; reviewId: string; person: ReviewPersonValues; by: string }): Promise<boolean> {
  return withTenant({ organizationId: input.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const [open] = await tx
        .select({ id: drawingReviews.id })
        .from(drawingReviews)
        .where(and(eq(drawingReviews.organizationId, input.organizationId), eq(drawingReviews.id, input.reviewId), isNull(drawingReviews.closedAt)))
      if (!open) return false
      const joined = await tx
        .insert(drawingReviewPeople)
        .values({ ...input.person, reviewId: open.id, organizationId: input.organizationId, addedBy: input.by })
        .onConflictDoNothing({ target: [drawingReviewPeople.reviewId, drawingReviewPeople.personId] })
        .returning({ personId: drawingReviewPeople.personId })
      return joined.length > 0
    })
  )
}

export async function recordResponse(input: {
  organizationId: string
  reviewId: string
  personId: string
  response: ReviewResponse
  note: string | null
  at: Date
}): Promise<boolean> {
  const rows = await withTenant({ organizationId: input.organizationId }, () =>
    getDb()
      .update(drawingReviewPeople)
      .set({ response: input.response, responseNote: input.note, respondedAt: input.at })
      .where(
        and(
          eq(drawingReviewPeople.organizationId, input.organizationId),
          eq(drawingReviewPeople.reviewId, input.reviewId),
          eq(drawingReviewPeople.personId, input.personId),
          eq(drawingReviewPeople.role, 'responds')
        )
      )
      .returning({ personId: drawingReviewPeople.personId })
  )
  return rows.length > 0
}

export async function recordVisit(organizationId: string, documentId: string, personId: string, at: Date): Promise<Date | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .insert(reviewVisits)
      .values({ organizationId, documentId, personId, visitedAt: at, previousAt: null })
      .onConflictDoUpdate({
        target: [reviewVisits.documentId, reviewVisits.personId],
        set: {
          previousAt: sql`CASE WHEN ${reviewVisits.visitedAt} < ${at.toISOString()}::timestamptz - interval '1 hour' THEN ${reviewVisits.visitedAt} ELSE ${reviewVisits.previousAt} END`,
          visitedAt: at,
        },
      })
      .returning({ previousAt: reviewVisits.previousAt })
  )
  return row?.previousAt ?? null
}

export async function readPreviousVisit(organizationId: string, documentId: string, personId: string): Promise<Date | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ previousAt: reviewVisits.previousAt })
      .from(reviewVisits)
      .where(
        and(
          eq(reviewVisits.organizationId, organizationId),
          eq(reviewVisits.documentId, documentId),
          eq(reviewVisits.personId, personId)
        )
      )
  )
  return row?.previousAt ?? null
}

export interface BulkNoteValues {
  groupedBy: BulkGroup
  label: string | null
  skipped: number
}

/** Notes changes for one person. Many at once, by area or by kind, are kept as one bulk record (ADR-0215). */
export async function insertNotes(
  organizationId: string,
  documentId: string,
  personId: string,
  annotationIds: readonly string[],
  at: Date,
  bulk: BulkNoteValues | null = null
): Promise<{ noted: string[]; bulkNote: AnnotationBulkNoteRow | null }> {
  if (annotationIds.length === 0) return { noted: [], bulkNote: null }
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`annotation_notes:${documentId}:${personId}`}, 0))`)
      const changes = await tx
        .select({ id: documentAnnotations.id })
        .from(documentAnnotations)
        .leftJoin(
          annotationNotes,
          and(eq(annotationNotes.annotationId, documentAnnotations.id), eq(annotationNotes.personId, personId))
        )
        .where(
          and(
            eq(documentAnnotations.organizationId, organizationId),
            eq(documentAnnotations.documentId, documentId),
            eq(documentAnnotations.kind, 'change'),
            inArray(documentAnnotations.id, [...annotationIds]),
            isNull(annotationNotes.annotationId)
          )
        )
      if (changes.length === 0) return { noted: [], bulkNote: null }
      const [bulkNote] =
        bulk && changes.length > 1
          ? await tx
              .insert(annotationBulkNotes)
              .values({ organizationId, documentId, personId, groupedBy: bulk.groupedBy, label: bulk.label, noted: changes.length, skipped: bulk.skipped, notedAt: at })
              .returning()
          : [null]
      const rows = await tx
        .insert(annotationNotes)
        .values(changes.map(({ id }) => ({ annotationId: id, organizationId, personId, notedAt: at, bulkNoteId: bulkNote?.id ?? null })))
        .onConflictDoNothing()
        .returning({ annotationId: annotationNotes.annotationId })
      return { noted: rows.map((row) => row.annotationId), bulkNote: bulkNote ?? null }
    })
  )
}

export async function listBulkNotes(organizationId: string, documentId: string): Promise<AnnotationBulkNoteRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(annotationBulkNotes)
      .where(and(eq(annotationBulkNotes.organizationId, organizationId), eq(annotationBulkNotes.documentId, documentId)))
      .orderBy(desc(annotationBulkNotes.notedAt))
      .limit(100)
  )
}

export async function markSent(organizationId: string, documentId: string, by: string, to: string, at: Date): Promise<string[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(documentAnnotations)
      .set({ sentAt: at, updatedAt: at })
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documentAnnotations.documentId, documentId),
          eq(documentAnnotations.status, 'open'),
          eq(documentAnnotations.doneBy, by),
          isNull(documentAnnotations.sentAt),
          sql`coalesce(${documentAnnotations.acceptedBy}, ${documentAnnotations.createdBy}) = ${to}`
        )
      )
      .returning({ id: documentAnnotations.id })
  )
  return rows.map((row) => row.id)
}
