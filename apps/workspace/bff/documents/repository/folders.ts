import 'server-only'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { shelfFolderWhere, type DocumentShelf } from '../shelf'
import { projectFolders } from '@/lib/db/schema/project-folders'

export async function findFolderPathsInProject(
  folderIds: readonly string[],
  projectId: string,
  organizationId: string,
): Promise<Map<string, string>> {
  if (folderIds.length === 0) return new Map()
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({ id: projectFolders.id, path: projectFolders.path })
      .from(projectFolders)
      .where(
        and(
          inArray(projectFolders.id, [...folderIds]),
          eq(projectFolders.projectId, projectId),
          isNull(projectFolders.deletedAt),
        ),
      ),
  )
  return new Map(rows.map((row) => [row.id, row.path]))
}

export async function findFolderPathOnShelf(
  shelf: DocumentShelf,
  folderId: string,
  organizationId: string,
): Promise<string | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select({ path: projectFolders.path })
      .from(projectFolders)
      .where(and(eq(projectFolders.id, folderId), shelfFolderWhere(shelf, organizationId)))
      .limit(1),
  )
  return row?.path ?? null
}

export async function folderIsInBin(organizationId: string, folderId: string | null): Promise<boolean> {
  if (!folderId) return false
  const [row] = await getDb()
    .select({ deletedAt: projectFolders.deletedAt })
    .from(projectFolders)
    .where(and(eq(projectFolders.id, folderId), eq(projectFolders.organizationId, organizationId)))
    .limit(1)
  return Boolean(row?.deletedAt)
}
