import { clearDocumentLocus } from './document-locus'
import type { PathFolder } from './folder-path-label'

export function folderSubtreeIds(folders: readonly Pick<PathFolder, 'id' | 'parentId'>[], folderId: string): Set<string> {
  const inside = new Set([folderId])
  for (let grown = true; grown; ) {
    grown = false
    for (const folder of folders) {
      if (folder.parentId !== null && inside.has(folder.parentId) && !inside.has(folder.id)) {
        inside.add(folder.id)
        grown = true
      }
    }
  }
  return inside
}

export function filesUnderFolder<T extends { folderId?: string | null }>(
  files: readonly T[],
  folders: readonly Pick<PathFolder, 'id' | 'parentId'>[],
  folderId: string | null
): readonly T[] {
  if (folderId === null) return files
  const inside = folderSubtreeIds(folders, folderId)
  return files.filter((file) => file.folderId != null && inside.has(file.folderId))
}

export function documentInFolderHref(
  pathname: string,
  search: string,
  document: { id: string; folderId?: string | null }
): string {
  const params = new URLSearchParams(search)
  if (document.folderId) params.set('folder', document.folderId)
  else params.delete('folder')
  clearDocumentLocus(params)
  params.set('doc', document.id)
  return `${pathname}?${params.toString()}`
}
