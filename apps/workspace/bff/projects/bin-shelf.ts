import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import {
  atLeast,
  clearanceOf,
  computeFolderAccess,
  effectiveFolderLevel,
  folderReadOnlyError,
  folderTree,
  loadCustomFolderTree,
  projectMayWriteDocuments,
  requireFolderWrite,
  type FolderLevel,
} from '@/lib/authz/folder-access'
import { listProjectFolderTree } from '@/lib/authz/folder-access-repository'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { requireProjectAccess } from '@/lib/authz/projects'
import { entryIdsForDocuments } from '@/lib/base-knowledge/store/document-entries'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import { getDb } from '@/lib/db'
import type { Document } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { requireShelfRead, requireShelfWrite } from '@/lib/documents/shelf-authz'
import {
  OFFICE_SHELF,
  shelfOwnerUserId,
  shelfProjectId,
  type DocumentShelf,
  type PersonalShelf,
} from '@/lib/documents/shelf'
import { createShelfFolder } from '@/lib/documents/shelf-folders'
import type { ShelvedDocument } from '@/lib/documents/shelved-document'
import { areOfficePages, isOfficeNorm, mayWriteOfficeDocument } from '@/lib/office-shelf/office-pages'
import { isUnderStandardsRoot } from '@/lib/office-shelf/standards-folder'
import type { FolderBinAuditAction } from './folder-bin'
import { findFolderInOrg, listDocumentIdsInFolders, type BinFolderRow } from './folder-bin-repository'
import { NORM_HAS_NO_BIN_REASON, type RestoreBlocked } from './folder-bin-wire'
import { createProjectFolder } from './folder-service'
import { findProjectInOrg } from './repository'

export const FOLDER_CONTENTS_PROTECTED_REASON = 'folder-contents-protected'

export interface ShelfBinAccess {
  levelOf(folderId: string): FolderLevel
  mayRestore(entry: { isPage: boolean }): Promise<boolean>
  seesEveryFolder: boolean
  restoreBlocked: Exclude<RestoreBlocked, 'folder_read_only'>
  mayPurge(): Promise<boolean>
}

export interface ShelfBinAudit {
  targetType: 'project' | 'organization'
  targetId: string
  binned: FolderBinAuditAction
  restored: FolderBinAuditAction
  purged: FolderBinAuditAction
}

export interface ShelfBinPolicy {
  /** `alone` are the documents when they are all that goes, and no folder with them. */
  assertMayDelete(session: AuthorizedSession, alone?: readonly ShelvedDocument[]): Promise<void>
  assertMayBinDocument(session: AuthorizedSession, doc: Document): Promise<void>
  createHolder(session: AuthorizedSession, doc: Document, name: string): Promise<CreatedHolder>
  assertMayBinSubtree(session: AuthorizedSession, root: BinFolderRow, subtree: readonly string[]): Promise<void>
  access(session: AuthorizedSession): Promise<ShelfBinAccess>
  assertMayPurge(session: AuthorizedSession): Promise<void>
  audit(organizationId: string): ShelfBinAudit
}

type CreatedHolder = { ok: true; folder: { id: string } } | { ok: false; error: string }

const PROJECT_WRITE = ['project:documents:write', 'project:edit'] as const

function contentsProtectedError(): ForbiddenError {
  return new ForbiddenError('This folder holds content you may not delete.', { reason: FOLDER_CONTENTS_PROTECTED_REASON })
}

async function passes(check: () => Promise<unknown>): Promise<boolean> {
  try {
    await check()
    return true
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return false
    throw error
  }
}

async function requireProject(organizationId: string, projectId: string) {
  const project = await findProjectInOrg(projectId, organizationId)
  if (!project) throw new NotFoundError('Project not found')
  return project
}

function projectBin(projectId: string): ShelfBinPolicy {
  return {
    async assertMayDelete(session) {
      await requireProjectAccess(session, projectId, [...PROJECT_WRITE])
      await requireProject(session.organizationId, projectId)
    },
    async assertMayBinDocument(session, doc) {
      await requireFolderWrite(session, projectId, [doc.folderId])
    },
    createHolder: (session, doc, name) => createProjectFolder({ projectId, parentId: doc.folderId, name }, session),
    async assertMayBinSubtree(session, root, subtree) {
      const folders = await loadCustomFolderTree(session.organizationId, projectId)
      if (!folders) return
      const access = computeFolderAccess(folders, await clearanceOf(session, projectId), '')
      if (!access.isVisible(root.id)) throw new NotFoundError('Folder not found')
      if (access.levelOf(root.id) !== 'write') throw folderReadOnlyError()
      for (const folderId of subtree) {
        if (folderId === root.id) continue
        if (!access.isVisible(folderId) || access.levelOf(folderId) !== 'write') throw contentsProtectedError()
      }
    },
    async access(session) {
      const { closed } = await requireProjectAccess(session, projectId, 'project:view')
      await requireProject(session.organizationId, projectId)
      const [folders, clearance] = await Promise.all([
        listProjectFolderTree(session.organizationId, projectId),
        clearanceOf(session, projectId),
      ])
      const tree = folderTree(folders)
      return {
        levelOf: (folderId) => effectiveFolderLevel(tree, clearance, folderId),
        mayRestore: () =>
          closed
            ? passes(() => requireProjectAccess(session, projectId, 'project:manage', { evenWhenClosed: true }))
            : projectMayWriteDocuments(session, projectId),
        seesEveryFolder: clearance.seesEverything,
        restoreBlocked: closed ? 'project_closed' : 'no_write',
        mayPurge: () => passes(() => requireProjectAccess(session, projectId, 'project:manage')),
      }
    },
    async assertMayPurge(session) {
      await requireProjectAccess(session, projectId, 'project:manage')
    },
    audit: () => ({
      targetType: 'project',
      targetId: projectId,
      binned: 'project.folder.binned',
      restored: 'project.folder.restored',
      purged: 'project.folder.purged',
    }),
  }
}

function normHasNoBin(): ConflictError {
  return new ConflictError('A norm is removed in Normen & Richtlinien, not through the bin.', { reason: NORM_HAS_NO_BIN_REASON })
}

const officeShelfBin: ShelfBinPolicy = {
  assertMayDelete: (session, alone = []) => requireShelfWrite(session, OFFICE_SHELF, () => areOfficePages(alone)),
  async assertMayBinDocument(session, doc) {
    if (!(await mayWriteOfficeDocument(session, doc))) throw new ForbiddenError()
    if (await isOfficeNorm(doc)) throw normHasNoBin()
  },
  createHolder: (session, doc, name) =>
    createShelfFolder(session, OFFICE_SHELF, { parentId: doc.folderId, name }, () => areOfficePages([doc])),
  async assertMayBinSubtree(session, root, subtree) {
    if (isUnderStandardsRoot(root.path)) throw normHasNoBin()
    await assertNoActiveHold(session.organizationId, 'folder', root.id)
    const documentIds = await withTenant({ organizationId: session.organizationId }, () =>
      listDocumentIdsInFolders(getDb(), root.shelf, session.organizationId, subtree)
    )
    if ((await entryIdsForDocuments(session.organizationId, documentIds)).size > 0) throw normHasNoBin()
  },
  async access(session) {
    const manages = canManageOfficeShelf(session)
    return {
      levelOf: () => 'write',
      mayRestore: async ({ isPage }) => manages || isPage,
      seesEveryFolder: true,
      restoreBlocked: 'no_write',
      mayPurge: async () => manages,
    }
  },
  async assertMayPurge(session) {
    if (!canManageOfficeShelf(session)) throw new ForbiddenError()
  },
  audit: (organizationId) => ({
    targetType: 'organization',
    targetId: organizationId,
    binned: 'office_shelf.folder.binned',
    restored: 'office_shelf.folder.restored',
    purged: 'office_shelf.folder.purged',
  }),
}

function personalBin(shelf: PersonalShelf): ShelfBinPolicy {
  return {
    assertMayDelete: (session) => requireShelfWrite(session, shelf),
    async assertMayBinDocument(session, doc) {
      await requireShelfWrite(session, shelf)
      if (doc.ownerUserId !== shelf.userId) throw new NotFoundError('Document not found')
    },
    createHolder: (session, doc, name) => createShelfFolder(session, shelf, { parentId: doc.folderId, name }),
    async assertMayBinSubtree(session, root) {
      await assertNoActiveHold(session.organizationId, 'folder', root.id)
    },
    async access(session) {
      await requireShelfRead(session, shelf)
      return {
        levelOf: () => 'write',
        mayRestore: async () => true,
        seesEveryFolder: true,
        restoreBlocked: 'no_write',
        mayPurge: async () => true,
      }
    },
    assertMayPurge: (session) => requireShelfWrite(session, shelf),
    audit: (organizationId) => ({
      targetType: 'organization',
      targetId: organizationId,
      binned: 'personal_shelf.folder.binned',
      restored: 'personal_shelf.folder.restored',
      purged: 'personal_shelf.folder.purged',
    }),
  }
}

export interface BinPayloadShelf {
  projectId: string | null
  ownerUserId?: string
}

export function binPayloadShelf(shelf: DocumentShelf): BinPayloadShelf {
  const ownerUserId = shelfOwnerUserId(shelf)
  return { projectId: shelfProjectId(shelf), ...(ownerUserId ? { ownerUserId } : {}) }
}

export function binPolicyOf(shelf: DocumentShelf): ShelfBinPolicy {
  switch (shelf.kind) {
    case 'project':
      return projectBin(shelf.projectId)
    case 'office_shelf':
      return officeShelfBin
    case 'personal':
      return personalBin(shelf)
  }
}

export interface BinEntryOf {
  root: BinFolderRow
  access: ShelfBinAccess
  policy: ShelfBinPolicy
}

export async function binEntryFor(session: AuthorizedSession, shelf: DocumentShelf, folderId: string): Promise<BinEntryOf> {
  const policy = binPolicyOf(shelf)
  const access = await policy.access(session)
  const root = await withTenant({ organizationId: session.organizationId }, () =>
    findFolderInOrg(getDb(), shelf, session.organizationId, folderId)
  )
  if (!root || !root.deletedAt || root.purgedAt || root.binRootId !== root.id) throw new NotFoundError('Folder not found')
  if (!atLeast(access.levelOf(root.id), 'read')) throw new NotFoundError('Folder not found')
  return { root, access, policy }
}
