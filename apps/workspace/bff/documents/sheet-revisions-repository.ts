import 'server-only'
import { and, desc, eq, inArray, isNull, notInArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { withTenant } from '@/lib/db/tenant-context'
import { MEASURE_SHAPES } from '@/lib/annotations/measure-shapes'
import type { AnnotationKind, AnnotationStatus } from '@/lib/annotations/types'
import type { DocumentVersionState } from './lifecycle-vocabulary'
import type { TitleBlockReading } from './sheet-revisions-wire'

/** The states a revision of a sheet has once it was issued: what the file route serves. */
export const ISSUED_STATES = ['published', 'superseded'] as const satisfies readonly DocumentVersionState[]
const MAX_REVISIONS = 500
const MAX_ITEMS = 5000

export interface RevisionRow {
  id: string
  versionNumber: number
  state: DocumentVersionState
  createdBy: string
  createdAt: Date
  publishedAt: Date | null
  changeNote: string | null
  contentHash: string | null
  titleBlockCode: string | null
  titleBlockIssuedOn: string | null
}

export interface RevisionItemRow {
  id: string
  number: number
  kind: AnnotationKind
  status: AnnotationStatus
  versionId: string | null
  createdAt: Date
  closedAt: Date | null
  doneAt: Date | null
}

export function listIssuedRevisions(organizationId: string, documentId: string): Promise<RevisionRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: documentVersions.id,
        versionNumber: documentVersions.versionNumber,
        state: documentVersions.state,
        createdBy: documentVersions.createdBy,
        createdAt: documentVersions.createdAt,
        publishedAt: documentVersions.publishedAt,
        changeNote: documentVersions.changeNote,
        contentHash: documentVersions.contentHash,
        titleBlockCode: documentVersions.titleBlockCode,
        titleBlockIssuedOn: documentVersions.titleBlockIssuedOn,
      })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.documentId, documentId),
          inArray(documentVersions.state, [...ISSUED_STATES])
        )
      )
      .orderBy(desc(documentVersions.versionNumber))
      .limit(MAX_REVISIONS)
  )
}

/** Every item of the sheet with what dates it: kept measurements are no items. */
export function listRevisionItems(organizationId: string, documentId: string): Promise<RevisionItemRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: documentAnnotations.id,
        number: documentAnnotations.number,
        kind: documentAnnotations.kind,
        status: documentAnnotations.status,
        versionId: documentAnnotations.versionId,
        createdAt: documentAnnotations.createdAt,
        closedAt: documentAnnotations.closedAt,
        doneAt: documentAnnotations.doneAt,
      })
      .from(documentAnnotations)
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documentAnnotations.documentId, documentId),
          notInArray(documentAnnotations.shape, [...MEASURE_SHAPES])
        )
      )
      .orderBy(documentAnnotations.number)
      .limit(MAX_ITEMS)
  )
}

/** Keeps what a revision's title block printed on the revision, once; a later reading does not overwrite it. */
export async function stampTitleBlock(organizationId: string, versionId: string, reading: TitleBlockReading): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb()
      .update(documentVersions)
      .set({ titleBlockCode: reading.code?.trim().slice(0, 16) || null, titleBlockIssuedOn: reading.issuedOn })
      .where(
        and(
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.id, versionId),
          isNull(documentVersions.titleBlockCode),
          isNull(documentVersions.titleBlockIssuedOn)
        )
      )
  )
}
