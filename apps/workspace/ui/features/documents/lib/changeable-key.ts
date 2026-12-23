import { itemOf, type SelectionKey } from './selection-key'

export function changeableKeyTest<File extends { id: string; folderId?: string | null }>(
  folders: readonly { id: string; parentId?: string | null }[],
  files: readonly File[],
  mayWriteAt: (folderId: string | null) => boolean,
  shelfMay: { changeFolders: boolean; changeFile: (file: File) => boolean } = { changeFolders: true, changeFile: () => true }
): (key: SelectionKey) => boolean {
  const folderParent = new Map(folders.map((folder) => [folder.id, folder.parentId ?? null]))
  const fileOf = new Map(files.map((file) => [file.id, file]))
  return (key) => {
    const { kind, id } = itemOf(key)
    if (kind === 'folder') return shelfMay.changeFolders && mayWriteAt(id) && mayWriteAt(folderParent.get(id) ?? null)
    const file = fileOf.get(id)
    if (!file) return shelfMay.changeFolders
    return shelfMay.changeFile(file) && mayWriteAt(file.folderId ?? null)
  }
}
