import { namesHold } from '@/lib/search/name-match'
import type { FolderItem } from '../file-types'
import { folderSubtreeIds } from './search-scope'

export function foldersMatching<T extends Pick<FolderItem, 'id' | 'parentId' | 'name'>>(
  folders: readonly T[],
  query: string,
  withinFolderId: string | null
): T[] {
  const inside = withinFolderId === null ? null : folderSubtreeIds(folders, withinFolderId)
  return folders.filter(
    (folder) => folder.id !== withinFolderId && (inside === null || inside.has(folder.id)) && namesHold([folder.name], query)
  )
}
