import 'server-only'
import { ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { clearanceOf, computeFolderAccess, requireFolderWrite } from '@/lib/authz/folder-access'
import { listProjectFolderTree } from '@/lib/authz/folder-access-repository'
import type { DocumentShelf } from '@/lib/documents/shelf'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { createShelfFolder, listShelfFolders, type FolderRow } from '@/lib/documents/shelf-folders'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { deleteEmptyCreatedFolder } from '@/lib/projects/cleanup-repository'
import { copyFolderNameOf } from './naming'
import type { CopyItem, CopyRefusal } from './types'

export type ShelfFolder = Pick<FolderRow, 'id' | 'parentId' | 'name' | 'path'>

export interface ReadableFolders {
  folders: readonly ShelfFolder[]
  readable(folderId: string): boolean
}

export async function readableFolders(session: AuthorizedSession, shelf: DocumentShelf): Promise<ReadableFolders> {
  const folders = await listShelfFolders(session, shelf)
  if (shelf.kind === 'project') {
    const [tree, clearance] = await Promise.all([
      listProjectFolderTree(session.organizationId, shelf.projectId),
      clearanceOf(session, shelf.projectId),
    ])
    const access = computeFolderAccess(tree, clearance, '')
    return { folders, readable: (folderId) => access.isVisible(folderId) }
  }
  if (shelf.kind === 'office_shelf') {
    const { hiddenOfficeShelfFolderIds } = await import('@/lib/office-shelf/folder-service')
    const hidden = new Set(hiddenOfficeShelfFolderIds(session, folders))
    return { folders, readable: (folderId) => !hidden.has(folderId) }
  }
  return { folders, readable: () => true }
}

export interface FolderCopyPlan {
  items: CopyItem[]
  refusals: CopyRefusal[]
  copiedFolderIds: string[]
}

const insideOf = (path: string, folderPath: string): boolean => path === folderPath || path.startsWith(`${folderPath}/`)

export function planFolderCopies(
  selectedIds: readonly string[],
  shelfFolders: ReadableFolders,
  target: { id: string | null; path: string; across?: boolean },
  copyWord: string
): FolderCopyPlan {
  const byId = new Map(shelfFolders.folders.map((folder) => [folder.id, folder]))
  const children = new Map<string | null, ShelfFolder[]>()
  for (const folder of shelfFolders.folders) {
    const siblings = children.get(folder.parentId ?? null) ?? []
    siblings.push(folder)
    children.set(folder.parentId ?? null, siblings)
  }
  const plan: FolderCopyPlan = { items: [], refusals: [], copiedFolderIds: [] }
  const present = selectedIds.flatMap((id) => {
    const folder = byId.get(id)
    if (folder && shelfFolders.readable(id)) return [folder]
    plan.refusals.push({ kind: 'folder', id, reason: 'gone' })
    return []
  })
  const tops = present.filter((folder) => !present.some((other) => other !== folder && insideOf(folder.path, other.path)))
  const walk = (folder: ShelfFolder): void => {
    for (const child of children.get(folder.id) ?? []) {
      if (!shelfFolders.readable(child.id)) {
        plan.refusals.push({ kind: 'folder', id: child.id, reason: 'unreadable' })
        continue
      }
      plan.items.push({ kind: 'folder', id: child.id, name: child.name, into: folder.id })
      plan.copiedFolderIds.push(child.id)
      walk(child)
    }
  }
  for (const folder of tops) {
    if (!target.across && target.id && insideOf(target.path, folder.path)) {
      plan.refusals.push({ kind: 'folder', id: folder.id, reason: 'into_itself' })
      continue
    }
    const duplicate = !target.across && (folder.parentId ?? null) === target.id
    const name = copyFolderNameOf(folder.name, duplicate, copyWord)
    plan.items.push({ kind: 'folder', id: folder.id, name, ...(duplicate ? { choice: 'keep_both' as const } : {}) })
    plan.copiedFolderIds.push(folder.id)
    walk(folder)
  }
  return plan
}

export function subtreeOf(items: readonly CopyItem[], rootId: string): CopyItem[] {
  const inside = new Set([rootId])
  const seen = new Set<string>()
  const subtree: CopyItem[] = []
  for (const item of items) {
    if (seen.has(item.id) || !item.into || !inside.has(item.into)) continue
    seen.add(item.id)
    subtree.push(item)
    if (item.kind === 'folder') inside.add(item.id)
  }
  return subtree
}

type CreatedFolder = { ok: true; folder: { id: string } } | { ok: false; error: string }

export async function createCopiedFolder(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  parentId: string | null,
  name: string
): Promise<CreatedFolder> {
  if (shelf.kind === 'project') {
    const { createProjectFolder } = await import('@/lib/projects/folder-service')
    return createProjectFolder({ projectId: shelf.projectId, parentId, name }, session)
  }
  if (shelf.kind === 'office_shelf' && parentId) {
    const { officeShelfHiddenFolderIds } = await import('@/lib/office-shelf/folder-service')
    if ((await officeShelfHiddenFolderIds(session)).includes(parentId)) throw new ForbiddenError()
  }
  return createShelfFolder(session, shelf, { parentId, name })
}

export async function removeCopiedFolder(session: AuthorizedSession, shelf: DocumentShelf, folderId: string): Promise<boolean> {
  await requireShelfWrite(session, shelf)
  if (shelf.kind === 'project') await requireFolderWrite(session, shelf.projectId, [folderId])
  const removed = await deleteEmptyCreatedFolder(session.organizationId, shelf, folderId)
  if (removed) publishShelfChanged(session.organizationId, shelf, { folders: true })
  return removed
}
