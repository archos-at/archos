import { eq } from 'drizzle-orm'
import { ApiError } from '@/lib/api/errors'
import { getDb } from '@/lib/db'
import { isUniqueViolation } from '@/lib/db/errors'
import { documents, type Document } from '@/lib/db/schema/documents'
import { getProjectFolderAccess, requireFolderWrite } from '@/lib/authz/folder-access'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { areOfficePages } from '@/lib/office-shelf/office-pages'
import { placeProjectDocuments } from '@/lib/projects/collection-placement'
import { assertIfcMayBeFiledIn } from '@/lib/projects/ifc-folder-guard'
import { findProjectInOrg } from '@/lib/projects/repository'
import { UNKNOWN_CONTENT_TYPE } from '@/lib/storage/admission'
import { findDocumentForSession } from './access'
import { declareOrLeaveToReconcile } from './declare-changed'
import { documentDisplayName, fileNameOf, storedUnder, type StoredName } from './display-name'
import { nameConflictWith, ReplaceUnavailableError } from './name-conflict'
import { WITHOUT_REPLACE, type NameConflict, type NameConflictResolution } from './name-conflict-wire'
import { refuseUnseenHolder } from './name-holder'
import {
  findFreeDocumentName,
  findLiveDocumentByFilename,
  type DocumentNamePlace,
  type LiveDocumentNameHolder,
} from './repository'
import { LIVE_NAME_INDEX } from './unique-conflicts'
import { documentShelf, type DocumentShelf } from './shelf'
import { requireShelfWrite } from './shelf-authz'
import { findShelfFolder } from './shelf-folders'
import { publishShelfChanged } from './shelf-live'

const FOLDER_NOT_FOUND: Record<DocumentShelf['kind'], string> = {
  project: 'Folder not found in this project.',
  office_shelf: 'Folder not found in the office shelf.',
  personal: 'Folder not found in your own shelf.',
}

export interface MoveDocumentInput {
  documentId: string
  folderId: string | null
  expectedFolderId?: string | null
  onConflict?: NameConflictResolution
  /** Give back the name an earlier move took, unless the document was renamed since. */
  renamed?: { from: StoredName; to: string }
}

export interface MoveDocumentResult {
  id: string
  folderId: string | null
  filename?: string
}

interface PlacementDue {
  projectId: string
  collectionName: string
}

export type MoveDocumentOutcomeResult =
  | {
      ok: true
      document: MoveDocumentResult
      pending?: boolean
      changed?: boolean
      placementDue?: PlacementDue | null
      skipped?: true
      replacedInto?: string
      renamedFrom?: StoredName
    }
  | { ok: false; error: string; conflict?: NameConflict; movedSince?: true }

export interface MoveDocumentOptions {
  deferPlacement?: boolean
  request?: Request
}

export const MOVED_SINCE_MESSAGE = 'The document was moved since; it was left where it is.'

const NAME_CONFLICT_MESSAGE = 'A document of this name is already in the destination folder.'

function namePlaceIn(folderId: string | null, collectionName: string): DocumentNamePlace {
  return folderId === null ? { folderId: null, collectionName } : { folderId }
}

async function holderOfName(
  organizationId: string,
  place: DocumentNamePlace,
  documentId: string,
  stored: StoredName
): Promise<LiveDocumentNameHolder | null> {
  const names = [...new Set([documentDisplayName(stored), stored.filename])]
  for (const name of names) {
    const holder = await findLiveDocumentByFilename(organizationId, place, name, { excluding: documentId })
    if (holder) return holder
  }
  return null
}


export async function moveDocumentToFolder(
  input: MoveDocumentInput,
  session: AuthorizedSession,
  { deferPlacement = false, request }: MoveDocumentOptions = {},
): Promise<MoveDocumentOutcomeResult> {
  const document = await findDocumentForSession(session, input.documentId)

  if (!document) return { ok: false, error: 'Document not found.' }
  const isWhereItGoes = document.folderId === input.folderId
  if (input.expectedFolderId !== undefined && document.folderId !== input.expectedFolderId && !isWhereItGoes) {
    return { ok: false, error: MOVED_SINCE_MESSAGE, movedSince: true }
  }
  const shelf = documentShelf(document)
  if (!shelf) {
    return { ok: false, error: 'Only project and Archiv documents live in folders.' }
  }

  await requireShelfWrite(session, shelf, () => areOfficePages([document, { ...document, folderId: input.folderId }]))

  let targetCollection = document.collectionName
  if (shelf.kind === 'project') {
    const project = await findProjectInOrg(shelf.projectId, session.organizationId)
    if (!project) return { ok: false, error: 'Document not found.' }
    const access = await getProjectFolderAccess(session, shelf.projectId, project.collectionName)
    if (!access.isVisible(document.folderId)) return { ok: false, error: 'Document not found.' }
    if (!access.isVisible(input.folderId)) return { ok: false, error: FOLDER_NOT_FOUND.project }
    await requireFolderWrite(session, shelf.projectId, [document.folderId, input.folderId])
    targetCollection = access.collectionFor(input.folderId)
    assertIfcMayBeFiledIn(document.filename, targetCollection, project.collectionName)
  }

  if (input.folderId && !(await findShelfFolder(shelf, session.organizationId, input.folderId))) {
    return { ok: false, error: FOLDER_NOT_FOUND[shelf.kind] }
  }

  if (isWhereItGoes) {
    return {
      ok: true,
      document: { id: document.id, folderId: document.folderId },
      pending: false,
      placementDue: null,
      changed: false,
    }
  }

  const place = namePlaceIn(input.folderId, targetCollection)
  const current: StoredName = { filename: document.filename, displayName: document.displayName ?? null }
  const formerName = input.renamed && fileNameOf(documentDisplayName(current)) === input.renamed.to ? input.renamed.from : null
  const stored = formerName ?? current
  const name = documentDisplayName(stored)
  const conflictWith = async (holder: LiveDocumentNameHolder): Promise<MoveDocumentOutcomeResult> => {
    await refuseUnseenHolder(session, holder, name)
    const suggestedName = await findFreeDocumentName(session.organizationId, place, name)
    const keepsEveryFile = shelf.kind === 'personal' || (shelf.kind === 'office_shelf' && !canManageOfficeShelf(session))
    const choices = keepsEveryFile ? WITHOUT_REPLACE : undefined
    return { ok: false, error: NAME_CONFLICT_MESSAGE, conflict: nameConflictWith(holder, name, input.folderId, suggestedName, choices) }
  }
  const holder = await holderOfName(session.organizationId, place, document.id, stored)
  let renameTo: string | null = null
  if (holder) {
    switch (input.onConflict) {
      case undefined:
        return conflictWith(holder)
      case 'skip':
        return { ok: true, document: { id: document.id, folderId: document.folderId }, pending: false, placementDue: null, changed: false, skipped: true }
      case 'replace':
        return replaceWithMoved(session, shelf, document, holder, request)
      case 'keep_both':
        renameTo = await findFreeDocumentName(session.organizationId, place, name)
    }
  }

  const crossing = shelf.kind === 'project' && targetCollection !== document.collectionName

  let updated: MoveDocumentResult
  try {
    updated = await refileRow(document.id, input.folderId, renameTo === null ? formerName : storedUnder(renameTo))
  } catch (error) {
    const winner = isUniqueViolation(error, LIVE_NAME_INDEX) ? await holderOfName(session.organizationId, place, document.id, stored) : null
    if (!winner) throw error
    return conflictWith(winner)
  }
  publishShelfChanged(session.organizationId, shelf)
  const moved: MoveDocumentResult = renameTo === null ? { id: updated.id, folderId: updated.folderId } : updated
  const renamed = renameTo === null ? {} : { renamedFrom: current }

  if (crossing) {
    const placementDue = { projectId: shelf.projectId, collectionName: targetCollection }
    if (deferPlacement) return { ok: true, document: moved, pending: true, placementDue, changed: true, ...renamed }
    await placeProjects(session.organizationId, [shelf.projectId])
    const placed = await isInCollection(session, document.id, targetCollection)
    return { ok: true, document: moved, pending: !placed, placementDue: null, changed: true, ...renamed }
  }

  await declareOrLeaveToReconcile(session.organizationId, [document.id], 'move')

  return { ok: true, document: moved, pending: false, placementDue: null, changed: true, ...renamed }
}

async function refileRow(documentId: string, folderId: string | null, renameTo: StoredName | null): Promise<MoveDocumentResult> {
  const [updated] = await getDb()
    .update(documents)
    .set({
      folderId,
      ...renameTo,
      updatedAt: new Date(),
    })
    .where(eq(documents.id, documentId))
    .returning({ id: documents.id, folderId: documents.folderId, filename: documents.filename })
  return updated
}

async function replaceWithMoved(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  document: Document,
  holder: LiveDocumentNameHolder,
  request: Request | undefined,
): Promise<MoveDocumentOutcomeResult> {
  if (shelf.kind === 'personal') throw new ReplaceUnavailableError(document.id)
  const { assertMayBinDocument, moveDocumentToBin } = await import('@/lib/projects/document-bin')
  await assertMayBinDocument(session, document.id)
  const [{ uploadToShelf }, { withNewestBytes }, { bringHeldText }] = await Promise.all([
    import('./shelf-upload'),
    import('@/lib/pages/working-copy'),
    import('@/lib/pages/service'),
  ])
  const file = { name: holder.filename, type: document.contentType ?? UNKNOWN_CONTENT_TYPE, copyOf: { metadata: document.metadata } }
  await withNewestBytes(document, (bytes) =>
    uploadToShelf(session, shelf, { file: { ...file, ...bytes }, folderId: holder.folderId, onConflict: { replaces: holder.id } }, request),
  )
  await bringHeldText(session, document, holder.id, request)
  await moveDocumentToBin(session, document.id, request, { leaveSubpages: { replacedBy: holder.id } })
  return {
    ok: true,
    document: { id: holder.id, folderId: holder.folderId, filename: holder.filename },
    pending: false,
    placementDue: null,
    changed: true,
    replacedInto: holder.id,
  }
}

async function placeProjects(organizationId: string, projectIds: Iterable<string>): Promise<void> {
  for (const projectId of new Set(projectIds)) {
    try {
      await placeProjectDocuments(organizationId, projectId)
    } catch (error) {
      console.warn(`[documents] placement of project ${projectId} failed; the placement sweep finishes it`, error)
    }
  }
}

async function isInCollection(session: AuthorizedSession, documentId: string, collectionName: string): Promise<boolean> {
  const after = await findDocumentForSession(session, documentId)
  return after?.collectionName === collectionName
}

export interface DocumentMoveOutcome {
  documentId: string
  ok: boolean
  error: string | null
  pending?: boolean
  changed?: boolean
  conflict?: NameConflict
}

export interface MoveDocumentsOptions {
  deadline?: number
  onProgress?: (done: number) => Promise<void> | void
  concurrency?: number
}

export async function moveDocumentsToFolders(
  moves: readonly MoveDocumentInput[],
  session: AuthorizedSession,
  { deadline, onProgress, concurrency = 1 }: MoveDocumentsOptions = {},
): Promise<DocumentMoveOutcome[]> {
  const settled: Array<{ outcome: DocumentMoveOutcome; placementDue?: PlacementDue }> = []
  let next = 0
  let done = 0
  const lane = async (): Promise<void> => {
    while (next < moves.length) {
      if (deadline !== undefined && Date.now() >= deadline) return
      const index = next++
      if (done > 0) await onProgress?.(done)
      settled[index] = await moveOne(moves[index], session)
      done += 1
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, moves.length)) }, lane))
  const outcomes = settled.map((item) => item.outcome)
  const crossed = settled.flatMap((item) => (item.placementDue ? [{ outcome: item.outcome, placementDue: item.placementDue }] : []))
  await placeProjects(
    session.organizationId,
    crossed.map((item) => item.placementDue.projectId),
  )
  for (const { outcome, placementDue } of crossed) {
    outcome.pending = !(await isInCollection(session, outcome.documentId, placementDue.collectionName))
  }
  return outcomes
}

async function moveOne(
  move: MoveDocumentInput,
  session: AuthorizedSession,
): Promise<{ outcome: DocumentMoveOutcome; placementDue?: PlacementDue }> {
  try {
    const result = await moveDocumentToFolder(move, session, { deferPlacement: true })
    if (!result.ok) {
      const conflict = result.conflict ? { conflict: result.conflict } : {}
      return { outcome: { documentId: move.documentId, ok: false, error: result.error, pending: false, ...conflict } }
    }
    return {
      outcome: {
        documentId: move.documentId,
        ok: true,
        error: null,
        pending: result.pending,
        changed: result.changed ?? true,
      },
      placementDue: result.placementDue ?? undefined,
    }
  } catch (error) {
    if (!(error instanceof ApiError)) console.error(`[documents] move of ${move.documentId} failed`, error)
    return {
      outcome: {
        documentId: move.documentId,
        ok: false,
        error: error instanceof ApiError ? error.message : 'Move failed.',
        pending: false,
      },
    }
  }
}
