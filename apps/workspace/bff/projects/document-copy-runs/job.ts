import 'server-only'
import { isApiError } from '@/lib/api/api-error'
import { FileMissingError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { bestEffort } from '@/lib/best-effort'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import type { DocumentCopyRun } from '@/lib/db/schema/document-copy-runs'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { storedUnder } from '@/lib/documents/display-name'
import { renameDocument } from '@/lib/documents/document-edits'
import { verdictPasses } from '@/lib/documents/document-reader'
import { NameConflictError } from '@/lib/documents/name-conflict'
import { NAME_CONFLICT_REASON, WITHOUT_REPLACE } from '@/lib/documents/name-conflict-wire'
import { uploadToShelf, type StoredSource, type UploadConflictPolicy, type UploadDocumentResult } from '@/lib/documents/shelf-upload'
import { withNewestBytes } from '@/lib/pages/working-copy'
import { UNKNOWN_CONTENT_TYPE } from '@/lib/storage/admission'
import type { DocumentCopyRunPayload, JobSliceResult } from '@/lib/jobs-queue/types'
import { findShelfFolder } from '@/lib/documents/shelf-folders'
import { IFC_IN_RESTRICTED_FOLDER } from '@/lib/projects/folder-bin-codes'
import { folderMatchKey } from '@/lib/projects/folders'
import { asRunRequester } from '@/lib/projects/run-requester'
import { sliceOf } from '@/lib/projects/run-slice'
import { createCopiedFolder, readableFolders, removeCopiedFolder, type ReadableFolders } from './folders'
import { nextFreeFolderName } from './naming'
import { findDocumentCopyRun, listChildFolders, updateDocumentCopyRun } from './repository'
import { copiesAcross, sourceShelfOf, targetShelfOf } from './shelves'
import type { CopiedItem, CopyConflict, CopyItem, CopyRefusal, CopyRefusalReason } from './types'

type CopyOutcome =
  | { copied: CopiedItem }
  | { conflict: CopyConflict['conflict'] }
  | { skipped: true }
  | { deferred: true }
  | { reason: CopyRefusalReason }

export function copyRefusalOf(error: unknown): CopyRefusalReason {
  if (error instanceof FileMissingError) return 'file_missing'
  if (!isApiError(error)) return 'failed'
  if (error.status === 403) return 'forbidden'
  if (error.status === 404) return 'gone'
  const details = error.details as { code?: unknown; reason?: unknown } | undefined
  if (error.status === 409 && details?.code === IFC_IN_RESTRICTED_FOLDER) return 'ifc_restricted'
  if (error.status === 409 && details?.reason === LEGAL_HOLD_REASON) return 'legal_hold'
  return 'failed'
}

interface SliceShelves {
  sourceFolders: () => Promise<ReadableFolders>
}

function sliceShelves(session: AuthorizedSession, run: DocumentCopyRun): SliceShelves {
  let read: Promise<ReadableFolders> | null = null
  return { sourceFolders: () => (read ??= readableFolders(session, sourceShelfOf(run))) }
}

function isHeld(source: Pick<Document, 'status' | 'screeningOutcome'>): boolean {
  return source.status === 'quarantined' || (source.screeningOutcome !== null && !verdictPasses(source))
}

async function storeCopy(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  folderId: string | null,
  file: StoredSource,
  onConflict: UploadConflictPolicy
): Promise<UploadDocumentResult> {
  const target = targetShelfOf(run)
  if (target.kind !== 'office_shelf') return uploadToShelf(session, target, { file, folderId, onConflict })
  const { uploadOfficeShelfDocument } = await import('@/lib/office-shelf/service')
  return uploadOfficeShelfDocument(session, file, undefined, { folderId, onConflict })
}

async function acrossRefusal(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  source: Pick<Document, 'id' | 'folderId'>,
  folderId: string | null
): Promise<CopyRefusalReason | null> {
  const { licenceOfDocument } = await import('@/lib/base-knowledge/text-guard')
  const licence = await licenceOfDocument(session.organizationId, source.id)
  if (licence && (licence.licensed || licence.held)) return 'licensed'
  const intoOffice = targetShelfOf(run).kind === 'office_shelf'
  if (run.scope !== 'office_shelf' && !intoOffice) return null
  const { isUnderStandards } = await import('@/lib/office-shelf/service')
  if (run.scope === 'office_shelf' && (await isUnderStandards(session, source.folderId))) return 'licensed'
  return intoOffice && (await isUnderStandards(session, folderId)) ? 'forbidden' : null
}

async function copyDocument(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  item: CopyItem,
  folderId: string | null
): Promise<CopyOutcome> {
  try {
    const source = await getAccessibleDocument(session, item.id)
    if (isHeld(source)) return { reason: 'held' }
    const { refuseLicensedFileForAgent } = await import('@/lib/base-knowledge/door-guard')
    await refuseLicensedFileForAgent(session, item.id)
    if (copiesAcross(run)) {
      const refused = await acrossRefusal(session, run, source, folderId)
      if (refused) return { reason: refused }
    } else if (run.scope === 'office_shelf') {
      const { assertMoveKeepsOutOfStandards } = await import('@/lib/office-shelf/service')
      await assertMoveKeepsOutOfStandards(session, item.id, folderId)
    }
    const { filename, displayName } = storedUnder(item.name)
    const file = { name: filename, type: source.contentType ?? UNKNOWN_CONTENT_TYPE, copyOf: { metadata: source.metadata } }
    const result = await withNewestBytes(source, (bytes) => storeCopy(session, run, folderId, { ...file, ...bytes }, item.choice ?? 'refuse'))
    if (result.skipped || result.unchanged) return { skipped: true }
    const replaced = item.replaces !== undefined && result.documentId === item.replaces
    if (displayName && !replaced) {
      await bestEffort(`giving the copy of ${item.id} its title`, () => renameDocument(session, result.documentId, displayName, undefined, 'keep_both'))
    }
    return { copied: { id: item.id, copyId: result.documentId, filename: result.filename, ...(replaced ? { replaced: true as const } : {}) } }
  } catch (error) {
    if (error instanceof NameConflictError) return { conflict: error.conflict }
    const reason = copyRefusalOf(error)
    if (reason === 'failed') console.warn(`[copy-run] copying document ${item.id} failed:`, error)
    return { reason }
  }
}

async function nameForFolder(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  item: CopyItem,
  parentId: string | null
): Promise<{ name: string } | { conflict: CopyConflict['conflict'] }> {
  const target = targetShelfOf(run)
  const siblings = await listChildFolders(session.organizationId, target, parentId)
  const clash = siblings.find((sibling) => folderMatchKey(sibling.name) === folderMatchKey(item.name))
  if (!clash) return { name: item.name }
  const free = nextFreeFolderName(item.name, new Set(siblings.map((sibling) => folderMatchKey(sibling.name))))
  if (item.choice === 'keep_both' || !(await readableFolders(session, target)).readable(clash.id)) return { name: free }
  return {
    conflict: {
      reason: NAME_CONFLICT_REASON,
      name: item.name,
      folderId: parentId,
      existingDocumentId: clash.id,
      existingName: clash.name,
      suggestedName: free,
      choices: WITHOUT_REPLACE,
    },
  }
}

async function copyFolder(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  item: CopyItem,
  parentId: string | null,
  shelves: SliceShelves
): Promise<CopyOutcome> {
  try {
    if (!(await shelves.sourceFolders()).readable(item.id)) return { reason: 'unreadable' }
    const named = await nameForFolder(session, run, item, parentId)
    if ('conflict' in named) return named
    const created = await createCopiedFolder(session, targetShelfOf(run), parentId, named.name)
    if (!created.ok) {
      console.warn(`[copy-run] copying folder ${item.id} failed: ${created.error}`)
      return { reason: 'failed' }
    }
    return { copied: { kind: 'folder', id: item.id, copyId: created.folder.id, filename: named.name } }
  } catch (error) {
    const reason = copyRefusalOf(error)
    if (reason === 'failed') console.warn(`[copy-run] copying folder ${item.id} failed:`, error)
    return { reason }
  }
}

function copyItem(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  item: CopyItem,
  folderCopies: ReadonlyMap<string, string>,
  shelves: SliceShelves
): Promise<CopyOutcome> {
  const into = item.into ? folderCopies.get(item.into) : run.targetFolderId
  if (into === undefined) return Promise.resolve({ deferred: true })
  return item.kind === 'folder' ? copyFolder(session, run, item, into, shelves) : copyDocument(session, run, item, into)
}

async function removeCopy(session: AuthorizedSession, run: DocumentCopyRun, copy: CopiedItem): Promise<CopyRefusalReason | null> {
  const copyId = copy.copyId
  try {
    if (copy.kind === 'folder') {
      const shelf = targetShelfOf(run)
      if (await removeCopiedFolder(session, shelf, copyId)) return null
      return (await findShelfFolder(shelf, session.organizationId, copyId)) ? 'not_empty' : null
    }
    if (run.targetScope === 'office_shelf' && !canManageOfficeShelf(session)) {
      const { moveDocumentToBin } = await import('@/lib/projects/document-bin')
      await moveDocumentToBin(session, copyId)
      return null
    }
    const { deleteDocument } = await import('@/lib/documents/document-edits')
    await deleteDocument(session, copyId)
    return null
  } catch (error) {
    const reason = copyRefusalOf(error)
    if (reason === 'gone') return null
    if (reason === 'failed') console.warn(`[copy-run] removing copy ${copyId} failed:`, error)
    return reason
  }
}

async function ownWorkingRun(
  session: AuthorizedSession,
  runId: string,
  status: 'copying' | 'removing'
): Promise<DocumentCopyRun | null> {
  const run = await findDocumentCopyRun(session.organizationId, runId)
  return run && run.status === status && run.requestedBy === session.userId ? run : null
}

async function workRun(
  session: AuthorizedSession,
  payload: DocumentCopyRunPayload,
  status: 'copying' | 'removing',
  slice: (session: AuthorizedSession, run: DocumentCopyRun, payload: DocumentCopyRunPayload) => Promise<JobSliceResult<DocumentCopyRunPayload>>
): Promise<JobSliceResult<DocumentCopyRunPayload>> {
  const run = await ownWorkingRun(session, payload.runId, status)
  if (!run) return { done: true, payload }
  return asRunRequester(session, [sourceShelfOf(run), targetShelfOf(run)], () => slice(session, run, payload))
}

export function runCopyItemsSlice(
  session: AuthorizedSession,
  payload: DocumentCopyRunPayload
): Promise<JobSliceResult<DocumentCopyRunPayload>> {
  return workRun(session, payload, 'copying', copySlice)
}

async function copySlice(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  payload: DocumentCopyRunPayload
): Promise<JobSliceResult<DocumentCopyRunPayload>> {
  const copied = [...run.copied]
  const refusals: CopyRefusal[] = [...run.refusals]
  const conflicts: CopyConflict[] = [...run.conflicts]
  const skippedIds = [...run.skippedIds]
  const folderCopies = new Map(copied.filter((item) => item.kind === 'folder').map((item) => [item.id, item.copyId]))
  const slice = sliceOf(run.items, run.cursor)
  const shelves = sliceShelves(session, run)
  for (let item = slice.take(); item !== undefined; item = slice.take()) {
    const outcome = await copyItem(session, run, item, folderCopies, shelves)
    const kind = item.kind ? { kind: item.kind } : {}
    if ('conflict' in outcome) conflicts.push({ documentId: item.id, conflict: outcome.conflict })
    else if ('reason' in outcome) refusals.push({ ...kind, id: item.id, reason: outcome.reason })
    else if ('skipped' in outcome) skippedIds.push(item.id)
    else if ('copied' in outcome) {
      copied.push(outcome.copied)
      if (outcome.copied.kind === 'folder') folderCopies.set(item.id, outcome.copied.copyId)
    }
  }
  const cursor = slice.next()
  const finished = cursor >= run.items.length
  const saved = await updateDocumentCopyRun(
    session.organizationId,
    run.id,
    ['copying'],
    { cursor, copied, refusals, conflicts, skippedIds, ...(finished ? { status: 'copied', finishedAt: new Date() } : {}) },
    { cursor: run.cursor }
  )
  return { done: finished || !saved, payload }
}

export function removalOrder(copied: readonly CopiedItem[]): CopiedItem[] {
  return [...copied.filter((item) => item.kind !== 'folder'), ...copied.filter((item) => item.kind === 'folder').reverse()]
}

export function runRemoveCopiedItemsSlice(
  session: AuthorizedSession,
  payload: DocumentCopyRunPayload
): Promise<JobSliceResult<DocumentCopyRunPayload>> {
  return workRun(session, payload, 'removing', removeSlice)
}

async function removeSlice(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  payload: DocumentCopyRunPayload
): Promise<JobSliceResult<DocumentCopyRunPayload>> {
  const removed = [...run.removed]
  const removeFailures: CopyRefusal[] = [...run.removeFailures]
  const order = removalOrder(run.copied)
  const slice = sliceOf(order, run.removeCursor)
  for (let item = slice.take(); item !== undefined; item = slice.take()) {
    if (item.replaced) continue
    const reason = await removeCopy(session, run, item)
    const kind = item.kind ? { kind: item.kind } : {}
    if (reason) removeFailures.push({ ...kind, id: item.copyId, reason })
    else removed.push(item.copyId)
  }
  const removeCursor = slice.next()
  const finished = removeCursor >= order.length
  const saved = await updateDocumentCopyRun(
    session.organizationId,
    run.id,
    ['removing'],
    { removeCursor, removed, removeFailures, ...(finished ? { status: 'removed', finishedAt: new Date() } : {}) },
    { removeCursor: run.removeCursor }
  )
  return { done: finished || !saved, payload }
}
