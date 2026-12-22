import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { drawingReviewPeople, drawingReviews } from '@/lib/db/schema/drawing-reviews'
import { documentDisplayName } from '@/lib/documents/display-name'
import { documentVisibleTo, memberReader } from '@/lib/documents/visibility'

export interface UnansweredGuest {
  reviewId: string
  documentId: string
  documentName: string
  personId: string
  name: string
  note: string | null
  dueOn: string | null
  startedAt: Date
}

const LIMIT = 100

/** Guests who owe a response in an open round this person started. */
export async function listUnansweredGuests(organizationId: string, startedBy: string): Promise<UnansweredGuest[]> {
  const rows = await getDb()
    .select({ review: drawingReviews, person: drawingReviewPeople, document: documents })
    .from(drawingReviews)
    .innerJoin(drawingReviewPeople, and(eq(drawingReviewPeople.reviewId, drawingReviews.id), eq(drawingReviewPeople.organizationId, organizationId)))
    .innerJoin(documents, and(eq(documents.id, drawingReviews.documentId), eq(documents.organizationId, organizationId)))
    .where(
      and(
        eq(drawingReviews.organizationId, organizationId),
        eq(drawingReviews.startedBy, startedBy),
        isNull(drawingReviews.closedAt),
        eq(drawingReviewPeople.external, true),
        eq(drawingReviewPeople.role, 'responds'),
        isNull(drawingReviewPeople.response),
        documentVisibleTo(memberReader(startedBy))
      )
    )
    .orderBy(drawingReviews.startedAt)
    .limit(LIMIT)
  return rows.map(({ review, person, document }) => ({
    reviewId: review.id,
    documentId: review.documentId,
    documentName: documentDisplayName(document),
    personId: person.personId,
    name: person.name,
    note: review.note,
    dueOn: review.dueOn,
    startedAt: review.startedAt,
  }))
}
