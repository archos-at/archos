import 'server-only'
import { and, inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { OFFICE_SHELF, shelfFolderWhere } from '@/lib/documents/shelf'

export async function officeFolderPaths(organizationId: string, folderIds: readonly string[]): Promise<{ id: string; path: string }[]> {
  if (folderIds.length === 0) return []
  return getDb()
    .select({ id: projectFolders.id, path: projectFolders.path })
    .from(projectFolders)
    .where(and(shelfFolderWhere(OFFICE_SHELF, organizationId), inArray(projectFolders.id, [...folderIds])))
}
