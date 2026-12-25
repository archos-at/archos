import 'server-only'
import { ConflictError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { atLeast, folderReadOnlyError } from '@/lib/authz/folder-access'
import { getDb } from '@/lib/db'
import { isUniqueViolation } from '@/lib/db/errors'
import { withTenant } from '@/lib/db/tenant-context'
import { computePurgeAfter, folderGraceDays } from '@/lib/deletion/policy'
import { declareAll, declareOrLeaveToReconcile } from '@/lib/documents/declare-changed'
import { nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
import { shelfOwnerUserId, shelfProjectId, type DocumentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import type { ShelvedDocument } from '@/lib/documents/shelved-document'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { decodeDocumentListCursor, encodeDocumentListCursor } from '@/lib/documents/list-cursor'
import { binEntryFor, binPayloadShelf, binPolicyOf, type ShelfBinAccess } from './bin-shelf'
import {
  closeBinEntryRestored,
  findFolderInOrg,
  insertFolderBinEntry,
  listBinEntries,
  listBinEntryRoots,
  listDocumentIdsInFolders,
  listLivingSubtree,
  markFoldersBinned,
  rehomeFolder,
  takeBinLock,
  unbinFolders,
  type BinEntryRoot,
  type BinFolderRow,
  type FolderBinPayload,
} from './folder-bin-repository'
import { FOLDER_NAME_TAKEN_REASON } from './folder-bin-codes'
import { BIN_ENTRY_RUN_MAX, BIN_PAGE_SIZE, type BinListQuery, type RestoreBlocked } from './folder-bin-wire'
import { DELETION_LIFECYCLE } from '@/lib/db/schema/deletion-queue'
import { buildFolderPath } from './folders'
import { homesAfterBin, type Restorer } from './bin-home'
import { publishBinChanged } from './bin-live'
import { placeProjectDocuments } from './collection-placement'
import { assertMayReturnSubpages, binSubpages, returnSubpages, subpagesInEntry, type SubpagePlan } from './subpage-bin'

export { FOLDER_CONTENTS_PROTECTED_REASON } from './bin-shelf'
export { FolderNotInBinError, purgeBinnedFolder, purgeFolderFromBinNow, type FolderPurgeResult } from './folder-bin-purge'
export { FOLDER_NAME_TAKEN_REASON }

export interface BinFolderResult {
  documentsBinned: number
  foldersBinned: number
  subpagesBinned?: number
  purgeAfter: Date
}

interface BinOptions {
  purgeAfter?: Date
  onlyDocuments?: readonly string[]
  document?: ShelvedDocument
  subpages?: SubpagePlan
}

export const FOLDER_CONTENTS_CHANGED_REASON = 'folder-contents-changed'

export type FolderBinAuditAction =
  | 'project.folder.binned'
  | 'project.folder.restored'
  | 'project.folder.purged'
  | 'office_shelf.folder.binned'
  | 'office_shelf.folder.restored'
  | 'office_shelf.folder.purged'
  | 'personal_shelf.folder.binned'
  | 'personal_shelf.folder.restored'
  | 'personal_shelf.folder.purged'

export interface ShelfFolderRef {
  shelf: DocumentShelf
  folderId: string
}

export async function moveFolderToBin(
  session: AuthorizedSession,
  input: ShelfFolderRef,
  request?: Request,
  options: BinOptions = {}
): Promise<BinFolderResult> {
  const { organizationId } = session
  const { shelf } = input
  const policy = binPolicyOf(shelf)
  await policy.assertMayDelete(session, options.document ? [options.document] : [])
  const db = getDb()
  const root = await withTenant({ organizationId }, () => findFolderInOrg(db, shelf, organizationId, input.folderId))
  if (!root || root.deletedAt) throw new NotFoundError('Folder not found')

  const checked = await withTenant({ organizationId }, () => listLivingSubtree(db, shelf, organizationId, root.id))
  await policy.assertMayBinSubtree(session, root, checked)

  const purgeAfter = options.purgeAfter ?? computePurgeAfter(new Date(), folderGraceDays())
  const at = new Date()
  const owner = binPayloadShelf(shelf)
  const binned = await withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      await takeBinLock(tx, shelf, organizationId)
      const subtree = await listLivingSubtree(tx, shelf, organizationId, root.id)
      if (subtree.length === 0) throw new NotFoundError('Folder not found')
      const known = new Set(checked)
      if (subtree.some((folderId) => !known.has(folderId))) {
        throw new ConflictError('The folder changed while it was being deleted. Please try again.')
      }
      if (options.onlyDocuments) {
        const held = await listDocumentIdsInFolders(tx, shelf, organizationId, subtree)
        const expected = new Set(options.onlyDocuments)
        if (held.length !== expected.size || held.some((id) => !expected.has(id))) {
          throw new ConflictError('The folder changed while it was being deleted. Please try again.', {
            reason: FOLDER_CONTENTS_CHANGED_REASON,
          })
        }
      }
      await markFoldersBinned(tx, shelf, organizationId, { folderIds: subtree, rootId: root.id, deletedBy: session.userId, at })
      const subpages = options.subpages ? await binSubpages(tx, shelf, organizationId, options.subpages, { rootId: root.id, deletedBy: session.userId, at }) : null
      const folderIds = [...subtree, ...(subpages?.holders ?? []).map(({ id }) => id)]
      const documentIds = await listDocumentIdsInFolders(tx, shelf, organizationId, folderIds)
      const payload: FolderBinPayload = {
        ...owner,
        folderIds,
        documents: documentIds.length,
        ...(options.document ? { documentId: options.document.id } : {}),
        ...(subpages ? { subpages } : {}),
      }
      await insertFolderBinEntry(tx, {
        organizationId,
        folderId: root.id,
        displayName: root.path,
        requestedBy: session.userId,
        ownerUserId: shelfOwnerUserId(shelf),
        purgeAfter,
        payload,
      })
      return { folderIds, subpages: subpages?.pages ?? 0, documentIds }
    })
  )
  const { folderIds, documentIds } = binned
  publishShelfChanged(organizationId, shelf, { folders: true })

  try {
    await declareAll(organizationId, documentIds)
  } catch (error) {
    console.error('[folder-bin] the file service did not take the documents of a deleted folder out of search:', root.id, error)
    try {
      await returnFromBin(session, shelf, root.id)
    } catch (undoError) {
      console.error('[folder-bin] undoing a delete the file service did not confirm also failed:', root.id, undoError)
    }
    throw new UpstreamError(
      'The folder could not be moved to the bin: the search index did not confirm. Nothing was deleted; please try again.'
    )
  }
  publishBinChanged(session, documentIds, { state: 'binned', documentId: options.document?.id ?? null })

  const audit = policy.audit(organizationId)
  await recordAuditEvent({
    organizationId,
    actor: { userId: session.userId, email: session.email },
    action: audit.binned,
    targetType: audit.targetType,
    targetId: audit.targetId,
    metadata: {
      folderId: root.id,
      documents: documentIds.length,
      folders: folderIds.length,
      ...(binned.subpages > 0 ? { subpages: binned.subpages } : {}),
      purgeAfter: purgeAfter.toISOString(),
    },
    request,
  })
  return { documentsBinned: documentIds.length, foldersBinned: folderIds.length, ...(binned.subpages > 0 ? { subpagesBinned: binned.subpages } : {}), purgeAfter }
}

export type RestoredTo = 'original' | 'root'

async function unbinEntry(
  organizationId: string,
  root: BinFolderRow,
  restorer: Restorer
): Promise<RestoreFolderResult & { documentIds: string[] }> {
  const { shelf } = root
  const db = getDb()
  const at = new Date()
  const restored = await withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      await takeBinLock(tx, shelf, organizationId)
      const subpages = await subpagesInEntry(organizationId, root.id, tx)
      if (!(await closeBinEntryRestored(tx, organizationId, root.id))) {
        throw new ConflictError('This folder can no longer be restored: its final deletion has started.')
      }
      const homeOf = homesAfterBin(tx, shelf, organizationId, restorer)
      const parent = await homeOf(root.parentId)
      const restoredTo: RestoredTo = root.parentId && !parent ? 'root' : 'original'
      const folderIds = await unbinFolders(tx, shelf, organizationId, root.id, at)
      const newPath = buildFolderPath(parent?.path ?? '', root.name)
      await rehomeFolder(tx, root, { parentId: parent?.id ?? null, newPath, at })
      const documentIds = await listDocumentIdsInFolders(tx, shelf, organizationId, folderIds)
      if (subpages) await returnSubpages(tx, shelf, organizationId, subpages, { homeOf, at })
      return { restoredTo, folders: folderIds.length, documentIds, subpages: subpages?.pages }
    })
  ).catch((error: unknown) => {
    if (!isUniqueViolation(error)) throw error
    throw new ConflictError('A folder with this name already exists there. Rename it, then restore again.', {
      reason: FOLDER_NAME_TAKEN_REASON,
    })
  })
  publishShelfChanged(organizationId, shelf, { folders: true })
  await backIntoSearch(organizationId, shelf, restored.documentIds)
  return { restoredTo: restored.restoredTo, folders: restored.folders, documents: restored.documentIds.length, documentIds: restored.documentIds, ...(restored.subpages ? { subpages: restored.subpages } : {}) }
}

async function backIntoSearch(organizationId: string, shelf: DocumentShelf, documentIds: readonly string[]): Promise<void> {
  if (documentIds.length === 0) return
  if (shelf.kind === 'project') {
    await placeProjectDocuments(organizationId, shelf.projectId).catch((error: unknown) => {
      console.error('[folder-bin] placing the documents of a restored folder failed, the placement sweep tries again:', error)
    })
  }
  await declareOrLeaveToReconcile(organizationId, documentIds, 'restore from the bin')
}

async function returnFromBin({ organizationId, userId }: AuthorizedSession, shelf: DocumentShelf, rootId: string): Promise<void> {
  const root = await withTenant({ organizationId }, () => findFolderInOrg(getDb(), shelf, organizationId, rootId))
  if (!root) return
  await unbinEntry(organizationId, root, { userId, seesEveryFolder: false })
}

export interface RestoreFolderResult {
  restoredTo: RestoredTo
  folders: number
  documents: number
  subpages?: number
}

export async function restoreFolderFromBin(
  session: AuthorizedSession,
  input: ShelfFolderRef,
  request?: Request,
  entry = { isPage: false }
): Promise<RestoreFolderResult> {
  const { root, access, policy } = await binEntryFor(session, input.shelf, input.folderId)
  if (access.levelOf(root.id) !== 'write' || !(await access.mayRestore(entry))) throw folderReadOnlyError()
  assertMayReturnSubpages(access, await subpagesInEntry(session.organizationId, root.id))

  const { restoredTo, folders, documents, documentIds, subpages } = await unbinEntry(session.organizationId, root, {
    userId: session.userId,
    seesEveryFolder: access.seesEveryFolder,
  })
  publishBinChanged(session, documentIds, { state: 'restored', documentId: null })

  const audit = policy.audit(session.organizationId)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: audit.restored,
    targetType: audit.targetType,
    targetId: audit.targetId,
    metadata: { folderId: root.id, documents, folders, ...(subpages ? { subpages } : {}), restoredTo },
    request,
  })
  return { restoredTo, folders, documents, ...(subpages ? { subpages } : {}) }
}

export interface FolderBinEntry {
  folderId: string
  name: string
  path: string
  deletedAt: Date
  deletedBy: { userId: string | null; name: string | null }
  purgeAfter: Date
  status: string
  documents: number
  folders: number
  canRestore: boolean
  restoreBlocked: RestoreBlocked | null
  document: { id: string; name: string; isPage: boolean } | null
  subpages: number
}

export interface FolderBinListing {
  entries: FolderBinEntry[]
  canPurge: boolean
  purgeable: number
  nextCursor: string | null
}

const PURGEABLE_STATUSES: readonly string[] = DELETION_LIFECYCLE.statesThatMayBecome('purging')
const RESTORABLE_STATUSES: readonly string[] = DELETION_LIFECYCLE.sourcesOf('restore')
const ENTRY_SCAN_LIMIT = BIN_ENTRY_RUN_MAX * 5

type BinEntryState = Pick<BinEntryRoot, 'status' | 'purgeStarted'>

const mayBePurged = (entry: BinEntryState) => PURGEABLE_STATUSES.includes(entry.status)
const mayBeRestored = (entry: BinEntryState) => RESTORABLE_STATUSES.includes(entry.status) && !entry.purgeStarted

async function listReadableBinEntries(
  organizationId: string,
  shelf: DocumentShelf,
  access: ShelfBinAccess,
  wanted: (entry: BinEntryState) => boolean
): Promise<BinEntryRoot[]> {
  const roots = await listBinEntryRoots(organizationId, shelf, ENTRY_SCAN_LIMIT)
  return roots
    .filter((root) => wanted(root) && atLeast(access.levelOf(root.folderId), 'read'))
    .slice(0, BIN_ENTRY_RUN_MAX)
}

export function listPurgeableBinEntries(organizationId: string, shelf: DocumentShelf, access: ShelfBinAccess): Promise<BinEntryRoot[]> {
  return listReadableBinEntries(organizationId, shelf, access, mayBePurged)
}

export function listRestorableBinEntries(organizationId: string, shelf: DocumentShelf, access: ShelfBinAccess): Promise<BinEntryRoot[]> {
  return listReadableBinEntries(organizationId, shelf, access, mayBeRestored)
}

export async function listFolderBin(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  query: BinListQuery = {}
): Promise<FolderBinListing> {
  const access = await binPolicyOf(shelf).access(session)
  const cursor = query.cursor ? decodeDocumentListCursor(query.cursor) : null
  const reader = await shelfReaderFor(session, { scope: shelf.kind, projectId: shelfProjectId(shelf) })
  const [page, mayRestoreAny, mayRestorePage, canPurge, directory, purgeable] = await Promise.all([
    listBinEntries(session.organizationId, shelf, reader, {
      limit: query.limit ?? BIN_PAGE_SIZE,
      ...(cursor ? { cursor: { deletedAt: cursor.createdAt, folderId: cursor.id } } : {}),
    }),
    access.mayRestore({ isPage: false }),
    access.mayRestore({ isPage: true }),
    access.mayPurge(),
    loadOrganizationDirectory(session.organizationId),
    access.mayPurge().then((may) => (may ? listPurgeableBinEntries(session.organizationId, shelf, access) : [])),
  ])
  const entries = page.rows.flatMap(({ purgeStarted, ...row }): FolderBinEntry[] => {
    const level = access.levelOf(row.folderId)
    if (!atLeast(level, 'read')) return []
    const person = row.deletedBy ? directory.get(row.deletedBy) : undefined
    const restorable = mayBeRestored({ status: row.status, purgeStarted })
    const mayRestore = row.document?.isPage ? mayRestorePage : mayRestoreAny
    return [
      {
        ...row,
        ...(row.document ? { name: nameWithoutMarkdownEnding(row.document.name), path: nameWithoutMarkdownEnding(row.path) } : {}),
        deletedBy: { userId: row.deletedBy, name: person?.name ?? person?.email ?? null },
        canRestore: restorable && level === 'write' && mayRestore,
        restoreBlocked: !restorable ? null : level !== 'write' ? 'folder_read_only' : mayRestore ? null : access.restoreBlocked,
      },
    ]
  })
  const nextCursor = page.nextCursor
    ? encodeDocumentListCursor({ createdAt: page.nextCursor.deletedAt, id: page.nextCursor.folderId })
    : null
  return { entries, canPurge, purgeable: purgeable.length, nextCursor }
}
