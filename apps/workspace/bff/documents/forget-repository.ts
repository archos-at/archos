import 'server-only'
import { and, eq, inArray, ne } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { documents } from '@/lib/db/schema/documents'
import { documentVersions } from '@/lib/db/schema/document-versions'

export async function listFileIdsOnlyOf(documentId: string, organizationId: string, db: DbExecutor = getDb()): Promise<string[]> {
  const [current, versions] = await Promise.all([
    db
      .select({ fileId: documents.fileId })
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId))),
    db
      .selectDistinct({ fileId: documentVersions.fileId })
      .from(documentVersions)
      .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.organizationId, organizationId))),
  ])
  const named = [...new Set([...current, ...versions].flatMap((row) => (row.fileId ? [row.fileId] : [])))]
  if (named.length === 0) return []

  const [otherDocuments, otherVersions] = await Promise.all([
    db
      .select({ fileId: documents.fileId })
      .from(documents)
      .where(
        and(eq(documents.organizationId, organizationId), ne(documents.id, documentId), inArray(documents.fileId, named)),
      ),
    db
      .selectDistinct({ fileId: documentVersions.fileId })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.organizationId, organizationId),
          ne(documentVersions.documentId, documentId),
          inArray(documentVersions.fileId, named),
        ),
      ),
  ])
  const shared = new Set([...otherDocuments, ...otherVersions].map((row) => row.fileId))
  return named.filter((fileId) => !shared.has(fileId))
}
