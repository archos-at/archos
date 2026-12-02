import { itemOf, type SelectionKey } from './selection-key'

export function changeableKeyTest(
  folders: readonly { id: string; parentId?: string | null }[],
  files: readonly { id: string; folderId?: string | null }[],
  mayWriteAt: (folderId: string | null) => boolean
): (key: SelectionKey) => boolean {
  const folderParent = new Map(folders.map((folder) => [folder.id, folder.parentId ?? null]))
  const fileFolder = new Map(files.map((file) => [file.id, file.folderId ?? null]))
  return (key) => {
    const { kind, id } = itemOf(key)
    if (kind === 'folder') return mayWriteAt(id) && mayWriteAt(folderParent.get(id) ?? null)
    const folderId = fileFolder.get(id)
    return folderId === undefined || mayWriteAt(folderId)
  }
}
