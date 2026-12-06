import 'server-only'
import { shelfFoldersOf, type DocumentShelf } from '@/lib/documents/shelf'
import { and, eq, isNull, notExists } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { documents } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'

export async function deleteEmptyCreatedFolder(organizationId: string, shelf: DocumentShelf, folderId: string): Promise<boolean> {
  const db = getDb()
  const child = alias(projectFolders, 'child')
  const rows = await withTenant({ organizationId }, () =>
    db
      .delete(projectFolders)
      .where(
        and(
          eq(projectFolders.id, folderId),
          shelfFoldersOf(shelf, organizationId),
          isNull(projectFolders.deletedAt),
          notExists(db.select({ id: documents.id }).from(documents).where(eq(documents.folderId, folderId))),
          notExists(db.select({ id: child.id }).from(child).where(eq(child.parentId, folderId)))
        )
      )
      .returning({ id: projectFolders.id })
  )
  return rows.length > 0
}
