import 'server-only'
import { and, asc, desc, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentVersions, type DocumentVersion } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import type { DocumentVersionStanding } from '../lifecycle-vocabulary'
import { refusalShown, versionStanding } from '../version-standing'
import { latestRoundsFor, roundCondition } from './rounds'
import { DOCUMENT_VERSION_STATES, OPEN_DOCUMENT_VERSION_STATES } from '../lifecycle-vocabulary'
import { documentVisibleTo, SCREENED_ONLY } from '../visibility'

export const DOCUMENT_VERSION_LIST_LIMIT = 500

const REFUSABLE_STATES = ['draft', 'changes_requested', 'discarded', 'rejected'] as const satisfies readonly DocumentVersion['state'][]

const REFUSAL_OVERFETCH = 4

export async function listDocumentVersions(
  documentId: string,
  organizationId: string,
): Promise<DocumentVersion[]> {
  const db = getDb()
  return db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.organizationId, organizationId),
      ),
    )
    .orderBy(asc(documentVersions.versionNumber))
    .limit(DOCUMENT_VERSION_LIST_LIMIT)
}

export type VersionPick = { readonly id: string } | { readonly number: number }

export async function listVersionsToServe(
  documentId: string,
  organizationId: string,
  picks: readonly VersionPick[],
): Promise<DocumentVersion[]> {
  const db = getDb()
  const ofDocument = and(eq(documentVersions.documentId, documentId), eq(documentVersions.organizationId, organizationId))
  const newest = await db
    .select()
    .from(documentVersions)
    .where(ofDocument)
    .orderBy(desc(documentVersions.versionNumber))
    .limit(DOCUMENT_VERSION_LIST_LIMIT)
  const missing = picks.filter((pick) =>
    !newest.some((row) => ('id' in pick ? row.id === pick.id : row.versionNumber === pick.number)),
  )
  const older = await Promise.all(
    missing.map(async (pick) => {
      const [row] = await db
        .select()
        .from(documentVersions)
        .where(and(ofDocument, 'id' in pick ? eq(documentVersions.id, pick.id) : eq(documentVersions.versionNumber, pick.number)))
        .limit(1)
      return row ?? null
    }),
  )
  const all = [...newest, ...older.filter((row): row is DocumentVersion => row !== null)]
  return [...new Map(all.map((row) => [row.id, row])).values()].sort((a, b) => a.versionNumber - b.versionNumber)
}

export async function findDocumentVersion(
  versionId: string,
  documentId: string,
  organizationId: string,
): Promise<DocumentVersion | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.id, versionId),
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.organizationId, organizationId),
      ),
    )
    .limit(1)
  return row ?? null
}

export async function findPreviousVersion(
  documentId: string,
  organizationId: string,
  versionNumber: number,
): Promise<DocumentVersion | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.organizationId, organizationId),
        lt(documentVersions.versionNumber, versionNumber),
      ),
    )
    .orderBy(desc(documentVersions.versionNumber))
    .limit(1)
  return row ?? null
}

export async function findDocumentVersionInOrg(
  versionId: string,
  organizationId: string,
): Promise<DocumentVersion | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.id, versionId),
        eq(documentVersions.organizationId, organizationId),
      ),
    )
    .limit(1)
  return row ?? null
}

export async function findPublishedVersion(
  documentId: string,
  organizationId: string,
): Promise<DocumentVersion | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.organizationId, organizationId),
        eq(documentVersions.state, 'published'),
      ),
    )
    .limit(1)
  return row ?? null
}

export async function findOpenVersion(
  documentId: string,
  organizationId: string,
): Promise<DocumentVersion | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.organizationId, organizationId),
        inArray(documentVersions.state, [...OPEN_DOCUMENT_VERSION_STATES]),
      ),
    )
    .limit(1)
  return row ?? null
}

export interface DocumentVersionSummary {
  documentId: string
  versionCount: number
  newestAt: Date
  state: DocumentVersionStanding
}

export async function listDocumentVersionSummaries(
  documentIds: readonly string[],
  organizationId: string,
): Promise<DocumentVersionSummary[]> {
  if (documentIds.length === 0) return []
  const db = getDb()
  const rows = await db
    .select({
      documentId: documentVersions.documentId,
      versionCount: sql<number>`count(*)`,
      newestId: sql<string>`(array_agg(${documentVersions.id} order by ${documentVersions.versionNumber} desc))[1]`,
    })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.organizationId, organizationId),
        inArray(documentVersions.documentId, [...documentIds]),
      ),
    )
    .groupBy(documentVersions.documentId)
    .limit(DOCUMENT_VERSION_LIST_LIMIT)
  if (rows.length === 0) return []

  const newestIds = rows.map((row) => row.newestId)
  const [newest, rounds] = await Promise.all([
    db
      .select()
      .from(documentVersions)
      .where(and(eq(documentVersions.organizationId, organizationId), inArray(documentVersions.id, newestIds))),
    latestRoundsFor(newestIds, organizationId),
  ])
  const byId = new Map(newest.map((version) => [version.id, version]))
  const known: readonly string[] = DOCUMENT_VERSION_STATES
  return rows.flatMap((row) => {
    const version = byId.get(row.newestId)
    if (!version || !known.includes(version.state)) return []
    return [
      {
        documentId: row.documentId,
        versionCount: Number(row.versionCount),
        newestAt: version.createdAt,
        state: versionStanding(version, rounds.get(version.id) ?? null),
      },
    ]
  })
}

export async function nextVersionNumber(
  documentId: string,
  organizationId: string,
): Promise<number> {
  const db = getDb()
  const [row] = await db
    .select({ highest: sql<number | null>`max(${documentVersions.versionNumber})` })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.organizationId, organizationId),
      ),
    )
  return row?.highest === null || row?.highest === undefined ? 1 : Number(row.highest) + 1
}

export async function listRefusedVersionsForConversation(
  conversationId: string,
  organizationId: string,
  limit: number,
): Promise<
  Array<{
    versionId: string
    documentId: string
    versionNumber: number
    state: 'changes_requested' | 'rejected'
    reviewComment: string
    reviewedBy: string | null
    reviewedAt: Date | null
    displayName: string | null
    filename: string
  }>
> {
  const db = getDb()
  const rows = await db
    .select({
      versionId: documentVersions.id,
      documentId: documentVersions.documentId,
      versionNumber: documentVersions.versionNumber,
      state: documentVersions.state,
      contentHash: documentVersions.contentHash,
      reviewComment: documentVersions.reviewComment,
      reviewedBy: documentVersions.reviewedBy,
      reviewedAt: documentVersions.reviewedAt,
      displayName: documents.displayName,
      filename: documents.filename,
    })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(
      and(
        eq(documentVersions.originConversationId, conversationId),
        eq(documentVersions.organizationId, organizationId),
        inArray(documentVersions.state, [...REFUSABLE_STATES]),
        isNotNull(documentVersions.reviewedAt),
        roundCondition('none'),
        documentVisibleTo(SCREENED_ONLY),
      ),
    )
    .orderBy(desc(documentVersions.reviewedAt))
    .limit(limit * REFUSAL_OVERFETCH)
  const rounds = await latestRoundsFor(
    rows.map((row) => row.versionId),
    organizationId,
  )
  return rows
    .flatMap((row) => {
      const round = rounds.get(row.versionId) ?? null
      const refusal = refusalShown(
        { ...row, reviewedAt: row.reviewedAt ? new Date(row.reviewedAt) : null },
        round ? { ...round, decidedAt: round.decidedAt ? new Date(round.decidedAt) : null } : null,
      )
      if (!refusal) return []
      return [
        {
          versionId: row.versionId,
          documentId: row.documentId,
          versionNumber: row.versionNumber,
          state: refusal.state,
          reviewComment: refusal.comment,
          reviewedBy: refusal.decidedBy,
          reviewedAt: refusal.decidedAt,
          displayName: row.displayName,
          filename: row.filename,
        },
      ]
    })
    .sort((a, b) => (b.reviewedAt?.getTime() ?? 0) - (a.reviewedAt?.getTime() ?? 0))
    .slice(0, limit)
}
