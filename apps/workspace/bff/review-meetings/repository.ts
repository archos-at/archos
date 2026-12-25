import 'server-only'
import { and, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { drawingReviewPeople, drawingReviews, type DrawingReviewPersonRow } from '@/lib/db/schema/drawing-reviews'
import {
  reviewMeetingPeople,
  reviewMeetingRecords,
  reviewMeetings,
  reviewMinutes,
  type ReviewMeetingPersonRow,
  type ReviewMeetingRecordRow,
  type ReviewMeetingRow,
  type ReviewMinutesRow,
} from '@/lib/db/schema/review-meetings'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, SCREENED_ONLY } from '@/lib/documents/visibility'

export interface MeetingRecord extends ReviewMeetingRow {
  people: ReviewMeetingPersonRow[]
}

export interface MeetingPersonValues {
  personId: string
  name: string
  label: string | null
  external: boolean
  present: boolean
}

const walks = (documentId: string) => sql`${documentId}::uuid = ANY (${reviewMeetings.documentIds})`

const overlaps = (documentIds: readonly string[]) =>
  sql`${reviewMeetings.documentIds} && ARRAY[${sql.join(
    documentIds.map((id) => sql`${id}::uuid`),
    sql`, `
  )}]::uuid[]`

async function withPeople(organizationId: string, meeting: ReviewMeetingRow | undefined): Promise<MeetingRecord | null> {
  if (!meeting) return null
  const people = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewMeetingPeople)
      .where(and(eq(reviewMeetingPeople.organizationId, organizationId), eq(reviewMeetingPeople.meetingId, meeting.id)))
      .orderBy(reviewMeetingPeople.name)
  )
  return { ...meeting, people }
}

export async function findRunningMeeting(organizationId: string, documentId: string): Promise<MeetingRecord | null> {
  const [meeting] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewMeetings)
      .where(and(eq(reviewMeetings.organizationId, organizationId), isNull(reviewMeetings.endedAt), walks(documentId)))
      .orderBy(desc(reviewMeetings.startedAt))
      .limit(1)
  )
  return withPeople(organizationId, meeting)
}

export async function findLatestMeeting(organizationId: string, documentId: string): Promise<MeetingRecord | null> {
  const [meeting] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewMeetings)
      .where(and(eq(reviewMeetings.organizationId, organizationId), walks(documentId)))
      .orderBy(desc(reviewMeetings.startedAt))
      .limit(1)
  )
  return withPeople(organizationId, meeting)
}

export async function endStaleMeetings(organizationId: string, documentIds: readonly string[], startedBefore: Date): Promise<void> {
  if (documentIds.length === 0) return
  await withTenant({ organizationId }, () =>
    getDb()
      .update(reviewMeetings)
      .set({ endedAt: sql`${reviewMeetings.startedAt} + interval '1 day'`, endedBy: sql`${reviewMeetings.startedBy}` })
      .where(
        and(
          eq(reviewMeetings.organizationId, organizationId),
          isNull(reviewMeetings.endedAt),
          lt(reviewMeetings.startedAt, startedBefore),
          overlaps(documentIds)
        )
      )
  )
}

export async function findOverlappingMeeting(organizationId: string, documentIds: readonly string[]): Promise<string | null> {
  if (documentIds.length === 0) return null
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ id: reviewMeetings.id })
      .from(reviewMeetings)
      .where(
        and(
          eq(reviewMeetings.organizationId, organizationId),
          isNull(reviewMeetings.endedAt),
          overlaps(documentIds)
        )
      )
      .limit(1)
  )
  return row?.id ?? null
}

export async function insertMeeting(input: {
  organizationId: string
  documentId: string
  documentIds: readonly string[]
  startedBy: string
  people: readonly MeetingPersonValues[]
}): Promise<string | null> {
  return withTenant({ organizationId: input.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const [meeting] = await tx
        .insert(reviewMeetings)
        .values({
          organizationId: input.organizationId,
          documentId: input.documentId,
          documentIds: [...input.documentIds],
          startedBy: input.startedBy,
        })
        .onConflictDoNothing()
        .returning({ id: reviewMeetings.id })
      if (!meeting) return null
      if (input.people.length > 0) {
        await tx
          .insert(reviewMeetingPeople)
          .values(input.people.map((person) => ({ ...person, meetingId: meeting.id, organizationId: input.organizationId })))
      }
      return meeting.id
    })
  )
}

export async function updateMeeting(input: {
  organizationId: string
  meetingId: string
  present?: readonly string[]
  end?: { by: string; at: Date }
}): Promise<boolean> {
  return withTenant({ organizationId: input.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const where = and(
        eq(reviewMeetings.organizationId, input.organizationId),
        eq(reviewMeetings.id, input.meetingId),
        isNull(reviewMeetings.endedAt)
      )
      const [meeting] = input.end
        ? await tx.update(reviewMeetings).set({ endedBy: input.end.by, endedAt: input.end.at }).where(where).returning({ id: reviewMeetings.id })
        : await tx.select({ id: reviewMeetings.id }).from(reviewMeetings).where(where)
      if (!meeting) return false
      if (input.present) {
        const here = [...input.present]
        const people = and(eq(reviewMeetingPeople.organizationId, input.organizationId), eq(reviewMeetingPeople.meetingId, meeting.id))
        await tx
          .update(reviewMeetingPeople)
          .set({ present: here.length > 0 ? inArray(reviewMeetingPeople.personId, here) : sql`false` })
          .where(people)
      }
      return true
    })
  )
}

export async function upsertRecord(input: {
  organizationId: string
  meetingId: string
  documentId: string
  annotationId: string
  decision: string | null
  assigneeId: string | null
  dueOn: string | null
  closed: boolean
  recordedBy: string
  at: Date
}): Promise<ReviewMeetingRecordRow> {
  const values = {
    organizationId: input.organizationId,
    meetingId: input.meetingId,
    documentId: input.documentId,
    annotationId: input.annotationId,
    decision: input.decision,
    assigneeId: input.assigneeId,
    dueOn: input.dueOn,
    closed: input.closed,
    recordedBy: input.recordedBy,
    recordedAt: input.at,
  }
  const [row] = await withTenant({ organizationId: input.organizationId }, () =>
    getDb()
      .insert(reviewMeetingRecords)
      .values(values)
      .onConflictDoUpdate({
        target: [reviewMeetingRecords.meetingId, reviewMeetingRecords.annotationId],
        set: {
          decision: values.decision,
          assigneeId: values.assigneeId,
          dueOn: values.dueOn,
          closed: values.closed,
          recordedBy: values.recordedBy,
          recordedAt: values.recordedAt,
        },
      })
      .returning()
  )
  return row
}

export async function latestRecordsOf(organizationId: string, documentId: string): Promise<ReviewMeetingRecordRow[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewMeetingRecords)
      .where(and(eq(reviewMeetingRecords.organizationId, organizationId), eq(reviewMeetingRecords.documentId, documentId)))
      .orderBy(desc(reviewMeetingRecords.recordedAt))
      .limit(2000)
  )
  const seen = new Set<string>()
  return rows.filter((row) => {
    if (seen.has(row.annotationId)) return false
    seen.add(row.annotationId)
    return true
  })
}

export async function recordsOfMeeting(organizationId: string, meetingId: string, documentId: string): Promise<ReviewMeetingRecordRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewMeetingRecords)
      .where(
        and(
          eq(reviewMeetingRecords.organizationId, organizationId),
          eq(reviewMeetingRecords.meetingId, meetingId),
          eq(reviewMeetingRecords.documentId, documentId)
        )
      )
  )
}

export async function openReviewSheets(organizationId: string, projectId: string): Promise<string[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ documentId: drawingReviews.documentId })
      .from(drawingReviews)
      .innerJoin(documents, and(eq(documents.id, drawingReviews.documentId), eq(documents.organizationId, drawingReviews.organizationId)))
      .where(
        and(
          eq(drawingReviews.organizationId, organizationId),
          isNull(drawingReviews.closedAt),
          eq(documents.projectId, projectId),
          documentVisibleTo(SCREENED_ONLY)
        )
      )
      .orderBy(desc(drawingReviews.startedAt))
      .limit(200)
  )
  return rows.map((row) => row.documentId)
}

export async function roundPeopleOf(organizationId: string, documentIds: readonly string[]): Promise<DrawingReviewPersonRow[]> {
  if (documentIds.length === 0) return []
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ person: drawingReviewPeople })
      .from(drawingReviewPeople)
      .innerJoin(
        drawingReviews,
        and(eq(drawingReviews.id, drawingReviewPeople.reviewId), eq(drawingReviews.organizationId, drawingReviewPeople.organizationId))
      )
      .where(
        and(
          eq(drawingReviewPeople.organizationId, organizationId),
          isNull(drawingReviews.closedAt),
          inArray(drawingReviews.documentId, [...documentIds])
        )
      )
      .orderBy(drawingReviewPeople.addedAt)
  )
  const seen = new Set<string>()
  return rows
    .map((row) => row.person)
    .filter((person) => {
      if (seen.has(person.personId)) return false
      seen.add(person.personId)
      return true
    })
}

export async function insertMinutes(input: {
  organizationId: string
  documentId: string
  reviewId: string | null
  meetingId: string | null
  asOf: Date
  content: Record<string, unknown>
  distribution: readonly string[]
  createdBy: string
}): Promise<ReviewMinutesRow> {
  const [row] = await withTenant({ organizationId: input.organizationId }, () =>
    getDb()
      .insert(reviewMinutes)
      .values({
        organizationId: input.organizationId,
        documentId: input.documentId,
        reviewId: input.reviewId,
        meetingId: input.meetingId,
        asOf: input.asOf,
        content: input.content,
        distribution: [...input.distribution],
        createdBy: input.createdBy,
      })
      .returning()
  )
  return row
}

export async function markMinutesSent(
  organizationId: string,
  minutesId: string,
  sent: { by: string; at: Date }
): Promise<ReviewMinutesRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(reviewMinutes)
      .set({ sentBy: sent.by, sentAt: sent.at })
      .where(and(eq(reviewMinutes.organizationId, organizationId), eq(reviewMinutes.id, minutesId)))
      .returning()
  )
  return row ?? null
}

export async function listMinutes(organizationId: string, documentId: string): Promise<Omit<ReviewMinutesRow, 'content'>[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: reviewMinutes.id,
        organizationId: reviewMinutes.organizationId,
        documentId: reviewMinutes.documentId,
        reviewId: reviewMinutes.reviewId,
        meetingId: reviewMinutes.meetingId,
        asOf: reviewMinutes.asOf,
        distribution: reviewMinutes.distribution,
        createdBy: reviewMinutes.createdBy,
        createdAt: reviewMinutes.createdAt,
        sentBy: reviewMinutes.sentBy,
        sentAt: reviewMinutes.sentAt,
      })
      .from(reviewMinutes)
      .where(and(eq(reviewMinutes.organizationId, organizationId), eq(reviewMinutes.documentId, documentId)))
      .orderBy(desc(reviewMinutes.createdAt))
      .limit(50)
  )
}

export async function findMinutes(organizationId: string, documentId: string, minutesId: string): Promise<ReviewMinutesRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewMinutes)
      .where(
        and(eq(reviewMinutes.organizationId, organizationId), eq(reviewMinutes.documentId, documentId), eq(reviewMinutes.id, minutesId))
      )
      .limit(1)
  )
  return row ?? null
}

export async function findMeeting(organizationId: string, meetingId: string): Promise<MeetingRecord | null> {
  const [meeting] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewMeetings)
      .where(and(eq(reviewMeetings.organizationId, organizationId), eq(reviewMeetings.id, meetingId)))
      .limit(1)
  )
  return withPeople(organizationId, meeting)
}

export async function versionNumberOf(organizationId: string, versionId: string | null): Promise<number | null> {
  if (!versionId) return null
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ versionNumber: documentVersions.versionNumber })
      .from(documentVersions)
      .where(and(eq(documentVersions.organizationId, organizationId), eq(documentVersions.id, versionId)))
      .limit(1)
  )
  return row ? Number(row.versionNumber) : null
}
