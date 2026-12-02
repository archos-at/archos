export type SelectionKind = 'document' | 'folder'
export type SelectionKey = `document:${string}` | `folder:${string}`

export interface SelectionItem {
  kind: SelectionKind
  id: string
}

export const documentKey = (id: string): SelectionKey => `document:${id}`
export const folderKey = (id: string): SelectionKey => `folder:${id}`

export function itemOf(key: SelectionKey): SelectionItem {
  const at = key.indexOf(':')
  return { kind: key.slice(0, at) as SelectionKind, id: key.slice(at + 1) }
}

export function isSelectionKey(value: string | undefined | null): value is SelectionKey {
  return typeof value === 'string' && /^(document|folder):./.test(value)
}

export function idsOfKind(keys: Iterable<SelectionKey>, kind: SelectionKind): string[] {
  const ids: string[] = []
  for (const key of keys) {
    const item = itemOf(key)
    if (item.kind === kind) ids.push(item.id)
  }
  return ids
}

export const documentIdsOf = (keys: Iterable<SelectionKey>): string[] => idsOfKind(keys, 'document')
export const folderIdsOf = (keys: Iterable<SelectionKey>): string[] => idsOfKind(keys, 'folder')

export function pickableAt(
  folders: readonly { id: string; parentId?: string | null }[],
  levelId: string | null,
  files: readonly { id: string }[]
): SelectionKey[] {
  return [
    ...folders.filter((folder) => (folder.parentId ?? null) === levelId).map((folder) => folderKey(folder.id)),
    ...files.map((file) => documentKey(file.id)),
  ]
}
