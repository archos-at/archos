import 'server-only'

import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { documentMailOrigins, mailOriginsByVersion } from '@/lib/mail-thread/mail-origins'
import type { Behind, DocumentVersionView } from './lifecycle-types'
import { versionsCopiedAt } from './model-facts'
import { behindOf } from './stale-draft'
import { versionBytesReadableBy } from './version-content'
import { latestRoundOf, latestRoundsFor } from './version-repository'
import { versionStanding, type StandingRound } from './version-standing'

export function versionViewOf(
  version: DocumentVersion,
  latestRound: StandingRound | null,
  behind: Behind | null = null,
): DocumentVersionView {
  return {
    id: version.id,
    documentId: version.documentId,
    versionNumber: version.versionNumber,
    state: versionStanding(version, latestRound),
    contentType: version.contentType,
    fileSize: version.fileSize,
    contentHash: version.contentHash,
    submittedBy: version.submittedBy,
    submittedAt: version.submittedAt?.toISOString() ?? null,
    reviewedBy: version.reviewedBy,
    reviewedAt: version.reviewedAt?.toISOString() ?? null,
    approvedBy: version.approvedBy,
    approvedAt: version.approvedAt?.toISOString() ?? null,
    publishedBy: version.publishedBy,
    publishedAt: version.publishedAt?.toISOString() ?? null,
    reviewComment: version.reviewComment,
    changeNote: version.changeNote ?? null,
    origin: version.origin,
    createdBy: version.createdBy,
    createdByActor: version.createdByActor,
    baseVersionId: version.baseVersionId,
    restoredFromVersionId: version.restoredFromVersionId,
    behind,
    createdAt: version.createdAt.toISOString(),
    updatedAt: version.updatedAt.toISOString(),
  }
}

export async function toDocumentVersionView(organizationId: string, version: DocumentVersion): Promise<DocumentVersionView> {
  return versionViewOf(version, await latestRoundOf(version.id, organizationId))
}

export async function readerVersionViews(
  session: AuthorizedSession,
  document: Document,
  rows: readonly DocumentVersion[],
): Promise<DocumentVersionView[]> {
  const readable = await versionBytesReadableBy(session, document, rows)
  const origins = mailOriginsByVersion(await documentMailOrigins(session, document))
  const rounds = await latestRoundsFor(
    rows.map((row) => row.id),
    session.organizationId,
  )
  const copied = await versionsCopiedAt(session.organizationId, document, rows)
  const numbers = new Map(rows.map((row) => [row.id, row.versionNumber]))
  const numberOf = (versionId: string) => numbers.get(versionId) ?? null
  return rows.map((version) => {
    const mailOrigins = origins.get(version.id)
    const copiedAt = copied.get(version.id)
    const behind = behindOf(version, document.publishedVersionId, numberOf)
    return {
      ...versionViewOf(version, rounds.get(version.id) ?? null, behind),
      bytesReadable: readable(version),
      ...(copiedAt ? { copiedAt: copiedAt.toISOString() } : {}),
      ...(mailOrigins ? { mailOrigins } : {}),
    }
  })
}
