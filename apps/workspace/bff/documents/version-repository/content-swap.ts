import 'server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentVersions, type DocumentVersion, type NewDocumentVersion } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { clearedItemBytes } from './item-bytes'
import type { DocumentVersionState } from '../lifecycle-vocabulary'
import { roundCondition } from './rounds'
import { LostCompareAndSwap } from './state-swap'
import type { Transaction } from './transaction'

export type VersionFileColumns = Pick<DocumentVersion, 'fileId' | 'contentType' | 'fileSize' | 'contentHash'>

export interface ExpectedVersionContent {
  state: DocumentVersionState
  fileId: string | null
  contentHash: string | null
  round?: 'open' | 'none' | 'any'
}

export interface SwapVersionContentInput {
  versionId: string
  documentId: string
  organizationId: string
  expected: ExpectedVersionContent
  patch: Partial<Omit<NewDocumentVersion, 'id' | 'organizationId' | 'documentId'>> & VersionFileColumns
  mirrorsItem: boolean
  itemUploadedBy?: string | null
}

export type SwapVersionContentOutcome =
  | { ok: true; version: DocumentVersion; previousFileUnnamed: boolean }
  | { ok: false; reason: 'conflict' }

export async function swapVersionContent(input: SwapVersionContentInput): Promise<SwapVersionContentOutcome> {
  const db = getDb()
  const { versionId, documentId, organizationId, expected, patch } = input
  try {
    return await db.transaction(async (tx) => {
      const [version] = await tx
        .update(documentVersions)
        .set({ ...patch, updatedAt: new Date() })
        .where(
          and(
            eq(documentVersions.id, versionId),
            eq(documentVersions.documentId, documentId),
            eq(documentVersions.organizationId, organizationId),
            eq(documentVersions.state, expected.state),
            expected.fileId === null ? isNull(documentVersions.fileId) : eq(documentVersions.fileId, expected.fileId),
            expected.contentHash === null
              ? isNull(documentVersions.contentHash)
              : eq(documentVersions.contentHash, expected.contentHash),
            roundCondition(expected.round ?? 'none'),
          ),
        )
        .returning()
      if (!version) throw new LostCompareAndSwap()

      if (input.mirrorsItem) {
        await tx
          .update(documents)
          .set({
            fileId: version.fileId,
            contentType: version.contentType,
            fileSize: version.fileSize,
            contentHash: version.contentHash,
            ...clearedItemBytes(version, documents),
            ...(input.itemUploadedBy ? { createdBy: input.itemUploadedBy } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId)))
      }

      const previousFileUnnamed =
        expected.fileId !== null && (await fileIsUnnamed(tx, documentId, organizationId, expected.fileId))
      return { ok: true as const, version, previousFileUnnamed }
    })
  } catch (error) {
    if (error instanceof LostCompareAndSwap) return { ok: false, reason: 'conflict' }
    throw error
  }
}

async function fileIsUnnamed(tx: Transaction, documentId: string, organizationId: string, fileId: string): Promise<boolean> {
  const rows = await tx.execute<{ named: boolean | string }>(sql`
    SELECT (
      EXISTS (
        SELECT 1 FROM document_versions v
        WHERE v.document_id = ${documentId}
          AND v.organization_id = ${organizationId}
          AND v.file_id = ${fileId}
      )
      OR EXISTS (
        SELECT 1 FROM documents d
        WHERE d.id = ${documentId}
          AND d.organization_id = ${organizationId}
          AND d.file_id = ${fileId}
      )
    ) AS named
  `)
  const named = Array.from(rows)[0]?.named
  return !(named === true || named === 't')
}
