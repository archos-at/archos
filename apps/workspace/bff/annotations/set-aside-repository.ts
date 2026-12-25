import 'server-only'
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { annotationItems, documentAnnotations, type DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import { withTenant } from '@/lib/db/tenant-context'
import type { FindingState } from './finding'
import { NOT_DONE } from './not-done'
import type { SetAsideReason } from './set-aside-wire'

export async function markSetAside(input: {
  organizationId: string
  documentId: string
  annotationId: string
  from: 'proposed' | 'open'
  reason: SetAsideReason
  note: string | null
  by: string
  at: Date
}): Promise<DocumentAnnotationRow | null> {
  const { organizationId, documentId, annotationId } = input
  const db = getDb()
  return withTenant({ organizationId }, async () => {
    const [row] = await db
      .update(documentAnnotations)
      .set({
        status: 'dismissed',
        closedBy: input.by,
        closedAt: input.at,
        setAsideReason: input.reason,
        setAsideNote: input.note,
        ...NOT_DONE,
        updatedAt: input.at,
      })
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documentAnnotations.documentId, documentId),
          eq(documentAnnotations.id, annotationId),
          eq(documentAnnotations.status, input.from),
          isNotNull(documentAnnotations.finding),
          isNull(documentAnnotations.delegatedBy)
        )
      )
      .returning()
    return row ?? null
  })
}

export async function unmarkSetAside(input: {
  organizationId: string
  documentId: string
  annotationId: string
  to: 'proposed' | 'open'
  at: Date
}): Promise<DocumentAnnotationRow | null> {
  const { organizationId, documentId, annotationId } = input
  const db = getDb()
  return withTenant({ organizationId }, async () => {
    const [row] = await db
      .update(documentAnnotations)
      .set({ status: input.to, closedBy: null, closedAt: null, setAsideReason: null, setAsideNote: null, updatedAt: input.at })
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documentAnnotations.documentId, documentId),
          eq(documentAnnotations.id, annotationId),
          eq(documentAnnotations.status, 'dismissed'),
          isNotNull(documentAnnotations.setAsideReason)
        )
      )
      .returning()
    return row ?? null
  })
}

export type SetAsideRow = Pick<
  DocumentAnnotationRow,
  | 'id'
  | 'documentId'
  | 'number'
  | 'page'
  | 'x'
  | 'y'
  | 'w'
  | 'h'
  | 'body'
  | 'finding'
  | 'findingSubject'
  | 'setAsideReason'
  | 'setAsideNote'
  | 'closedBy'
  | 'closedAt'
>

/** Keyed by documents the caller read through `getAccessibleDocument` and the revision links resolved for its reader. */
export async function listSetAsideFindings(
  organizationId: string,
  documentIds: readonly string[],
  findings: readonly FindingState[]
): Promise<SetAsideRow[]> {
  if (documentIds.length === 0 || findings.length === 0) return []
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        id: annotationItems.id,
        documentId: annotationItems.documentId,
        number: annotationItems.number,
        page: annotationItems.page,
        x: annotationItems.x,
        y: annotationItems.y,
        w: annotationItems.w,
        h: annotationItems.h,
        body: annotationItems.body,
        finding: annotationItems.finding,
        findingSubject: annotationItems.findingSubject,
        setAsideReason: annotationItems.setAsideReason,
        setAsideNote: annotationItems.setAsideNote,
        closedBy: annotationItems.closedBy,
        closedAt: annotationItems.closedAt,
      })
      .from(annotationItems)
      .where(
        and(
          eq(annotationItems.organizationId, organizationId),
          inArray(annotationItems.documentId, [...documentIds]),
          isNotNull(annotationItems.setAsideReason),
          inArray(annotationItems.finding, [...findings])
        )
      )
  )
  return rows.map((row) => ({
    ...row,
    number: Number(row.number),
    page: Number(row.page),
    closedAt: row.closedAt ? new Date(row.closedAt) : null,
  }))
}
