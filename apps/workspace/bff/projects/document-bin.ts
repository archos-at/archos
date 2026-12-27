import 'server-only'
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import { getDb } from '@/lib/db'
import type { Document } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { findDocumentForSession, getAccessibleDocument } from '@/lib/documents/access'
import { documentDisplayName, documentTitle, nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
import { moveDocumentToFolder } from '@/lib/documents/move-to-folder'
import { documentShelf, type DocumentShelf } from '@/lib/documents/shelf'
import { FOLDER_NAME_TAKEN } from '@/lib/documents/shelf-folders'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { areOfficePages } from '@/lib/office-shelf/office-pages'
import { isPage } from '@/lib/pages/page-document'
import { PAGE_CHANGED } from '@/lib/pages/page-wire'
import { workingCopyOf } from '@/lib/pages/working-copy'
import { binPolicyOf } from './bin-shelf'
import { deleteEmptyCreatedFolder } from './cleanup-repository'
import { moveFolderToBin, restoreFolderFromBin } from './folder-bin'
import { findActiveBinEntry, findFolderInOrg, type FolderBinPayload, type FolderQueueRow } from './folder-bin-repository'
import {
  BINNED_WITH_FOLDER_REASON,
  BINNED_WITH_PAGE_REASON,
  DOCUMENT_HAS_NO_BIN_REASON,
  DOCUMENT_NOT_IN_BIN_REASON,
  type DocumentBinResult,
  type DocumentRestoreResult,
} from './folder-bin-wire'
import { normalizeFolderName, validateFolderName } from './folders'
import { planSubpages, planToLeaveSubpages, unlessRefused, type SubpagePlan } from './subpage-bin'

const HOLDER_NAME_MAX = 110

async function shelfDocumentFor(session: AuthorizedSession, documentId: string): Promise<{ doc: Document; shelf: DocumentShelf }> {
  const doc = await findDocumentForSession(session, documentId)
  if (!doc) throw new NotFoundError('Document not found')
  const shelf = documentShelf(doc)
  if (!shelf) {
    throw new ConflictError('Only a document on a shelf can go to the bin; this one is deleted permanently.', {
      reason: DOCUMENT_HAS_NO_BIN_REASON,
    })
  }
  return { doc, shelf }
}

async function folderOf(organizationId: string, shelf: DocumentShelf, folderId: string | null) {
  if (!folderId) return null
  return withTenant({ organizationId }, () => findFolderInOrg(getDb(), shelf, organizationId, folderId))
}

function holderName(documentName: string, attempt: number): string {
  const base = normalizeFolderName(documentName).slice(0, HOLDER_NAME_MAX).trim()
  const named = attempt === 1 ? base : `${base} (${attempt})`
  const checked = validateFolderName(named)
  return checked.ok && checked.name ? checked.name : `${attempt}`
}

async function makeHolder(session: AuthorizedSession, shelf: DocumentShelf, doc: Document) {
  const policy = binPolicyOf(shelf)
  for (let attempt = 1; attempt <= 20; attempt++) {
    const created = await policy.createHolder(session, doc, holderName(documentTitle(doc), attempt))
    if (created.ok) return created.folder
    if (created.error !== FOLDER_NAME_TAKEN) throw new BadRequestError(created.error)
  }
  throw new ConflictError('Could not name the folder that takes the document to the bin.')
}

type DocumentBinEntry = Pick<FolderQueueRow, 'requestedBy' | 'requestedAt' | 'purgeAfter'> & { documentId: string }

async function documentEntryOf(organizationId: string, rootId: string): Promise<DocumentBinEntry | null> {
  const entry = await withTenant({ organizationId }, () => findActiveBinEntry(getDb(), organizationId, rootId))
  const documentId = (entry?.payload as Partial<FolderBinPayload> | null)?.documentId
  return entry && documentId ? { ...entry, documentId } : null
}

/** The document entry of the bin this one lies in: its own, or that of the page it went along with. */
export async function binEntryHolding(session: AuthorizedSession, documentId: string): Promise<DocumentBinEntry | null> {
  const doc = await findDocumentForSession(session, documentId)
  const shelf = doc && documentShelf(doc)
  const holder = shelf ? await folderOf(session.organizationId, shelf, doc.folderId) : null
  return holder?.deletedAt ? documentEntryOf(session.organizationId, holder.binRootId ?? holder.id) : null
}

export async function assertMayBinDocument(
  session: AuthorizedSession,
  documentId: string
): Promise<{ doc: Document; shelf: DocumentShelf }> {
  const { doc, shelf } = await shelfDocumentFor(session, documentId)
  await binPolicyOf(shelf).assertMayBinDocument(session, doc)
  await assertNoActiveHold(session.organizationId, 'document', documentId)
  const current = await folderOf(session.organizationId, shelf, doc.folderId)
  if (current?.deletedAt) throw new ConflictError('This document is already in the bin.')
  return { doc, shelf }
}

export interface BinDocumentOptions {
  /** The pages inside stay on their shelf: inside the page that takes this one's place, or one level up. */
  leaveSubpages?: { replacedBy: string | null }
  ifMatch?: string
}

async function assertStillAsRead(session: AuthorizedSession, documentId: string, ifMatch: string | undefined): Promise<void> {
  if (ifMatch === undefined) return
  const doc = await findDocumentForSession(session, documentId)
  if (doc && (await workingCopyOf(doc)).contentHash === ifMatch) return
  throw new ConflictError('The text changed since you read it', { reason: PAGE_CHANGED })
}

function subpagePlan(session: AuthorizedSession, doc: Document, shelf: DocumentShelf, { leaveSubpages }: BinDocumentOptions): Promise<SubpagePlan> {
  return leaveSubpages
    ? planToLeaveSubpages(session.organizationId, shelf, doc.id, leaveSubpages.replacedBy)
    : planSubpages(session.organizationId, shelf, doc.id, (subpageId) => assertMayBinSubpage(session, subpageId))
}

async function assertMayBinSubpage(session: AuthorizedSession, subpageId: string): Promise<void> {
  const { doc } = await assertMayBinDocument(session, subpageId)
  if (doc.status === 'quarantined') throw new ConflictError('A file that is held for review does not go to the bin.')
}

/** The pages that stay, as far as the person may see them. */
async function seenTitles(session: AuthorizedSession, documentIds: ReadonlySet<string>): Promise<DocumentBinResult['stayed']> {
  const seen = await Promise.all([...documentIds].map((id) => unlessRefused(() => getAccessibleDocument(session, id))))
  return seen.flatMap((doc) => (doc ? [{ id: doc.id, title: nameWithoutMarkdownEnding(documentDisplayName(doc)) }] : []))
}

export async function moveDocumentToBin(
  session: AuthorizedSession,
  documentId: string,
  request?: Request,
  options: BinDocumentOptions = {}
): Promise<DocumentBinResult> {
  const { doc, shelf } = await assertMayBinDocument(session, documentId)
  await assertStillAsRead(session, documentId, options.ifMatch)
  const subpages = isPage(doc) ? await subpagePlan(session, doc, shelf, options) : undefined
  const stayed = subpages && !options.leaveSubpages ? await seenTitles(session, subpages.staying) : []

  const holder = await makeHolder(session, shelf, doc)
  let moved = false
  try {
    const into = await moveDocumentToFolder({ documentId, folderId: holder.id, expectedFolderId: doc.folderId }, session)
    if (!into.ok) throw new BadRequestError(into.error)
    moved = true
    await assertStillAsRead(session, documentId, options.ifMatch)
    const binned = await moveFolderToBin(session, { shelf, folderId: holder.id }, request, {
      onlyDocuments: [documentId],
      document: doc,
      ...(subpages ? { subpages } : {}),
    })
    return {
      documentId,
      binEntryId: holder.id,
      purgeAfter: binned.purgeAfter.toISOString(),
      subpages: binned.subpagesBinned ?? 0,
      stayed,
    }
  } catch (error) {
    await undoBin(session, shelf, documentId, doc.folderId, holder.id, moved)
    throw error
  }
}

async function undoBin(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  documentId: string,
  folderId: string | null,
  holderId: string,
  moved: boolean
): Promise<void> {
  try {
    if (moved) {
      const back = await moveDocumentToFolder({ documentId, folderId, expectedFolderId: holderId, onConflict: 'keep_both' }, session)
      if (!back.ok) throw new Error(back.error)
    }
    if (await deleteEmptyCreatedFolder(session.organizationId, shelf, holderId)) {
      publishShelfChanged(session.organizationId, shelf, { folders: true })
    }
  } catch (error) {
    console.error(`[document-bin] undoing a failed bin of ${documentId} on ${shelf.kind} failed`, error)
  }
}

export async function restoreDocumentFromBin(
  session: AuthorizedSession,
  documentId: string,
  request?: Request
): Promise<DocumentRestoreResult> {
  const { doc, shelf } = await shelfDocumentFor(session, documentId)
  const holder = await folderOf(session.organizationId, shelf, doc.folderId)
  if (!holder?.deletedAt || holder.purgedAt) {
    throw new ConflictError('This document is not in the bin.', { reason: DOCUMENT_NOT_IN_BIN_REASON })
  }
  const rootId = holder.binRootId ?? holder.id
  const withDocumentId = (await documentEntryOf(session.organizationId, rootId))?.documentId
  if (rootId !== holder.id && withDocumentId) {
    throw new ConflictError('This page went to the bin with the page it lies in; restore that page instead.', {
      reason: BINNED_WITH_PAGE_REASON,
      documentId: withDocumentId,
    })
  }
  if (rootId !== holder.id || withDocumentId !== documentId) {
    throw new ConflictError('This document went to the bin with its folder; restore the folder instead.', {
      reason: BINNED_WITH_FOLDER_REASON,
      folderId: rootId,
    })
  }

  const { restoredTo, subpages = 0 } = await restoreFolderFromBin(session, { shelf, folderId: holder.id }, request, { isPage: await areOfficePages([doc]) })
  const target = restoredTo === 'root' ? null : ((await folderOf(session.organizationId, shelf, holder.id))?.parentId ?? null)
  const back = await moveDocumentToFolder(
    { documentId, folderId: target, expectedFolderId: holder.id, onConflict: 'keep_both' },
    session
  )
  if (!back.ok) throw new BadRequestError(back.error)
  if (await deleteEmptyCreatedFolder(session.organizationId, shelf, holder.id)) {
    publishShelfChanged(session.organizationId, shelf, { folders: true })
  }
  return { documentId, folderId: target, restoredTo, subpages }
}
