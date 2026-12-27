import type { FolderItem } from '../file-types'
import { folderSubtreeIds } from './search-scope'

const GERMAN: ReadonlyArray<readonly [RegExp, string]> = [
  [/ä/g, 'ae'],
  [/ö/g, 'oe'],
  [/ü/g, 'ue'],
  [/ß/g, 'ss'],
]

export function foldName(value: string): string {
  let folded = value.normalize('NFC').replace(/ẞ/g, 'ß').toLowerCase()
  for (const [letter, spelled] of GERMAN) folded = folded.replace(letter, spelled)
  return folded.normalize('NFD').replace(/\p{M}/gu, '')
}

const NAME_BREAKS = /[\s_\-.]+/g

export function nameWords(value: string): string {
  return foldName(value).replace(NAME_BREAKS, ' ').trim()
}

export function foldersMatching<T extends Pick<FolderItem, 'id' | 'parentId' | 'name'>>(
  folders: readonly T[],
  query: string,
  withinFolderId: string | null
): T[] {
  const needle = nameWords(query)
  if (needle === '') return []
  const inside = withinFolderId === null ? null : folderSubtreeIds(folders, withinFolderId)
  return folders.filter(
    (folder) => folder.id !== withinFolderId && (inside === null || inside.has(folder.id)) && nameWords(folder.name).includes(needle)
  )
}
