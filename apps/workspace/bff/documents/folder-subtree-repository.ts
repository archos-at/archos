import 'server-only'
import { and, asc, eq, gt, like, or } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { escapeLikePattern } from '@/lib/text/like-pattern'
import { shelfDocumentsOf, shelfFoldersOf, type DocumentShelf } from './shelf'

export async function listDocumentIdsUnderPaths(
  shelf: DocumentShelf,
  organizationId: string,
  paths: readonly string[],
  afterId: string | null,
  limit: number,
): Promise<string[]> {
  if (paths.length === 0) return []
  const under = paths.flatMap((path) => [
    eq(projectFolders.path, path),
    like(projectFolders.path, `${escapeLikePattern(path)}/%`),
  ])
  const rows = await getDb()
    .select({ id: documents.id })
    .from(documents)
    .innerJoin(projectFolders, eq(projectFolders.id, documents.folderId))
    .where(
      and(
        shelfDocumentsOf(shelf, organizationId),
        shelfFoldersOf(shelf, organizationId),
        or(...under),
        ...(afterId ? [gt(documents.id, afterId)] : []),
      ),
    )
    .orderBy(asc(documents.id))
    .limit(limit)
  return rows.map((row) => row.id)
}
