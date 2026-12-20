import type { FolderItem } from '../file-types'
import { sortFolders } from './file-sort'

export interface FolderTreeRow {
  id: string | null
  folder: FolderItem | null
  parentId: string | null
  level: number
  hasChildren: boolean
  expanded: boolean
  setSize: number
  posInSet: number
}

export type FolderChildren = ReadonlyMap<string | null, readonly FolderItem[]>

const BY_NAME = { key: 'name', direction: 'asc' } as const

export function folderChildren(folders: readonly FolderItem[], locale?: string): FolderChildren {
  const groups = new Map<string | null, FolderItem[]>()
  for (const folder of folders) {
    const parentId = folder.parentId ?? null
    groups.set(parentId, [...(groups.get(parentId) ?? []), folder])
  }
  return new Map([...groups].map(([parentId, group]) => [parentId, sortFolders(group, BY_NAME, locale)]))
}

export function folderTreeRows(children: FolderChildren, expanded: ReadonlySet<string>): FolderTreeRow[] {
  const top = children.get(null) ?? []
  const rows: FolderTreeRow[] = [
    { id: null, folder: null, parentId: null, level: 1, hasChildren: top.length > 0, expanded: true, setSize: 1, posInSet: 1 },
  ]
  const walk = (parentId: string | null, level: number, seen: ReadonlySet<string>): void => {
    const group = children.get(parentId) ?? []
    group.forEach((folder, index) => {
      if (seen.has(folder.id)) return
      const hasChildren = (children.get(folder.id) ?? []).length > 0
      const open = hasChildren && expanded.has(folder.id)
      rows.push({ id: folder.id, folder, parentId, level, hasChildren, expanded: open, setSize: group.length, posInSet: index + 1 })
      if (open) walk(folder.id, level + 1, new Set(seen).add(folder.id))
    })
  }
  walk(null, 2, new Set())
  return rows
}

export function folderAncestorIds(folders: readonly FolderItem[], folderId: string | null): string[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const ancestors: string[] = []
  let cursor = folderId === null ? null : (byId.get(folderId)?.parentId ?? null)
  while (cursor !== null && !ancestors.includes(cursor) && byId.has(cursor)) {
    ancestors.push(cursor)
    cursor = byId.get(cursor)?.parentId ?? null
  }
  return ancestors
}

export type FolderTreeMove = 'down' | 'up' | 'first' | 'last' | 'right' | 'left'

export type FolderTreeStep = { focus: string | null } | { expand: string } | { collapse: string } | null

export function folderTreeStep(rows: readonly FolderTreeRow[], from: string | null, move: FolderTreeMove): FolderTreeStep {
  const index = rows.findIndex((row) => row.id === from)
  if (index < 0) return rows.length > 0 ? { focus: rows[0].id } : null
  const row = rows[index]
  if (move === 'down') return index + 1 < rows.length ? { focus: rows[index + 1].id } : null
  if (move === 'up') return index > 0 ? { focus: rows[index - 1].id } : null
  if (move === 'first') return { focus: rows[0].id }
  if (move === 'last') return { focus: rows[rows.length - 1].id }
  if (move === 'right') {
    if (!row.hasChildren) return null
    if (!row.expanded && row.id !== null) return { expand: row.id }
    return index + 1 < rows.length ? { focus: rows[index + 1].id } : null
  }
  if (row.expanded && row.id !== null) return { collapse: row.id }
  return row.id === null ? null : { focus: row.parentId }
}

const TREE_KEYS: Record<string, FolderTreeMove> = {
  ArrowDown: 'down',
  ArrowUp: 'up',
  Home: 'first',
  End: 'last',
  ArrowRight: 'right',
  ArrowLeft: 'left',
}

export function folderTreeMoveOf(key: string): FolderTreeMove | null {
  return TREE_KEYS[key] ?? null
}
