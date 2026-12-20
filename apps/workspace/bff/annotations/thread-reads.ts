import 'server-only'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentAnnotationReplies, type DocumentAnnotationReplyRow } from '@/lib/db/schema/document-annotations'
import { annotationNotes } from '@/lib/db/schema/drawing-reviews'
import { withTenant } from '@/lib/db/tenant-context'
import { MAX_REPLIES_PER_ANNOTATION } from './types'

export async function listReplies(organizationId: string, annotationIds: readonly string[]) {
  if (annotationIds.length === 0) return new Map<string, DocumentAnnotationReplyRow[]>()
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select()
      .from(documentAnnotationReplies)
      .where(
        and(
          eq(documentAnnotationReplies.organizationId, organizationId),
          inArray(documentAnnotationReplies.annotationId, [...annotationIds])
        )
      )
      .orderBy(asc(documentAnnotationReplies.createdAt))
      .limit(annotationIds.length * MAX_REPLIES_PER_ANNOTATION)
  )
  const byAnnotation = new Map<string, DocumentAnnotationReplyRow[]>()
  for (const reply of rows) {
    const thread = byAnnotation.get(reply.annotationId) ?? []
    if (thread.length < MAX_REPLIES_PER_ANNOTATION) thread.push(reply)
    byAnnotation.set(reply.annotationId, thread)
  }
  return byAnnotation
}

export async function listNotes(organizationId: string, annotationIds: readonly string[]) {
  const byAnnotation = new Map<string, { personId: string; notedAt: Date }[]>()
  if (annotationIds.length === 0) return byAnnotation
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ annotationId: annotationNotes.annotationId, personId: annotationNotes.personId, notedAt: annotationNotes.notedAt })
      .from(annotationNotes)
      .where(and(eq(annotationNotes.organizationId, organizationId), inArray(annotationNotes.annotationId, [...annotationIds])))
      .orderBy(asc(annotationNotes.notedAt))
  )
  for (const row of rows) byAnnotation.set(row.annotationId, [...(byAnnotation.get(row.annotationId) ?? []), { personId: row.personId, notedAt: row.notedAt }])
  return byAnnotation
}
