import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { ConflictError } from '@/lib/api/errors'
import type { DbExecutor } from '@/lib/db/executor'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { shelfFoldersOf, shelfOwner, type DocumentShelf } from '@/lib/documents/shelf'
import { findFolderInOrg, type BinFolderRow } from './folder-bin-repository'
import { FOLDER_LIST_DELETED_REASON, RESTORE_FOLDER_FIRST_REASON } from './folder-bin-codes'
import { buildFolderPath } from './folders'

export type Home = Pick<BinFolderRow, 'id' | 'path'>

export interface Restorer {
  userId: string
  seesEveryFolder: boolean
}

const hasOwnList = (folder: BinFolderRow): boolean => folder.accessMode === 'custom'

function restoreFirst(entry: BinFolderRow): ConflictError {
  return new ConflictError(`Restore the folder "${entry.name}" first: what lay in it was open to the people on its list only.`, {
    reason: RESTORE_FOLDER_FIRST_REASON,
    folderId: entry.id,
    folderName: entry.name,
  })
}

function listDeleted(folder: BinFolderRow): ConflictError {
  return new ConflictError(
    `The folder "${folder.name}" and its access list are deleted for good. Somebody who sees every folder of the project can restore this; it then lies in a closed folder of that name.`,
    { reason: FOLDER_LIST_DELETED_REASON, folderId: folder.id, folderName: folder.name }
  )
}

/** Finds where something from the bin goes back to: never to a place that more people see than the one it lay in. */
export function homesAfterBin(
  tx: DbExecutor,
  shelf: DocumentShelf,
  organizationId: string,
  restorer: Restorer
): (folderId: string | null) => Promise<Home | null> {
  const closed = new Map<string, Home>()
  const find = async (folderId: string | null) => (folderId ? findFolderInOrg(tx, shelf, organizationId, folderId) : null)

  const isUnderList = async (folder: BinFolderRow | null): Promise<boolean> => {
    for (let at = folder; at; at = await find(at.parentId)) if (hasOwnList(at)) return true
    return false
  }

  const freePlace = async (parentPath: string, wanted: string): Promise<{ name: string; path: string }> => {
    for (let attempt = 1; ; attempt += 1) {
      const name = attempt === 1 ? wanted : `${wanted} (${attempt})`
      const path = buildFolderPath(parentPath, name)
      const [taken] = await tx
        .select({ id: projectFolders.id })
        .from(projectFolders)
        .where(and(shelfFoldersOf(shelf, organizationId), eq(projectFolders.path, path), isNull(projectFolders.deletedAt)))
        .limit(1)
      if (!taken) return { name, path }
    }
  }

  const closedFolder = async (list: BinFolderRow, parent: Home | null): Promise<Home> => {
    const made = closed.get(list.id)
    if (made) return made
    const home = { id: randomUUID(), ...(await freePlace(parent?.path ?? '', list.name)) }
    await tx.insert(projectFolders).values({
      ...shelfOwner(shelf, organizationId),
      ...home,
      parentId: parent?.id ?? null,
      accessMode: 'custom',
      accessChangedBy: restorer.userId,
      accessChangedAt: new Date(),
    })
    closed.set(list.id, home)
    return home
  }

  return async (folderId) => {
    let folder = await find(folderId)
    if (folder && !folder.deletedAt) return folder
    let list: BinFolderRow | null = null
    for (; folder?.purgedAt; folder = await find(folder.parentId)) if (!list && hasOwnList(folder)) list = folder
    if (!list && !(await isUnderList(folder))) return null
    if (folder?.deletedAt) throw restoreFirst((await find(folder.binRootId)) ?? folder)
    if (!list) return folder
    if (!restorer.seesEveryFolder) throw listDeleted(list)
    return closedFolder(list, folder)
  }
}
