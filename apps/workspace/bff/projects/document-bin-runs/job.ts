import 'server-only'
import { isApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import { getDb } from '@/lib/db'
import type { DocumentBinRun } from '@/lib/db/schema/document-bin-runs'
import { withTenant } from '@/lib/db/tenant-context'
import { findDocumentForSession } from '@/lib/documents/access'
import type { DocumentBinRunPayload, JobSliceResult } from '@/lib/jobs-queue/types'
import { binEntryHolding, moveDocumentToBin, restoreDocumentFromBin } from '@/lib/projects/document-bin'
import { findActiveBinEntry, findLivingFolder, type FolderQueueRow } from '@/lib/projects/folder-bin-repository'
import { DOCUMENT_NOT_IN_BIN_REASON } from '@/lib/projects/folder-bin-wire'
import { sliceOf } from '@/lib/projects/run-slice'
import { findDocumentBinRun, updateDocumentBinRun } from './repository'
import { OFFICE_SHELF, personalShelf, projectShelf, type DocumentShelf } from '@/lib/documents/shelf'
import { asBinRequester } from '@/lib/projects/bin-requester'
import type { DocumentBinRefusal, DocumentBinRefusalReason, FolderBinRefusal } from './types'

type Outcome = { purgeAfter: Date | null } | { reason: DocumentBinRefusalReason }

const isNotInBin = (error: unknown): boolean =>
  isApiError(error) && error.status === 409 && (error.details as { reason?: unknown } | undefined)?.reason === DOCUMENT_NOT_IN_BIN_REASON

const binnedInRun = (run: DocumentBinRun, entry: Pick<FolderQueueRow, 'requestedBy' | 'requestedAt'>): boolean =>
  entry.requestedBy === run.requestedBy && entry.requestedAt >= run.createdAt

async function alreadyBinned(session: AuthorizedSession, run: DocumentBinRun, documentId: string, binnedIds: readonly string[]): Promise<Outcome | null> {
  const entry = await binEntryHolding(session, documentId)
  if (!entry) return null
  const byThisRun = binnedIds.includes(entry.documentId) || (entry.documentId === documentId && binnedInRun(run, entry))
  return byThisRun ? { purgeAfter: entry.purgeAfter } : null
}

export function refusalOf(error: unknown): DocumentBinRefusalReason {
  if (!isApiError(error)) return 'failed'
  if (error.status === 403) return 'forbidden'
  if (error.status === 404) return 'gone'
  const reason = (error.details as { reason?: unknown } | undefined)?.reason
  if (error.status === 409 && reason === LEGAL_HOLD_REASON) return 'legal_hold'
  return 'failed'
}

async function binOne(session: AuthorizedSession, run: DocumentBinRun, documentId: string, binnedIds: readonly string[]): Promise<Outcome> {
  try {
    const already = await alreadyBinned(session, run, documentId, binnedIds)
    if (already) return already
    const doc = await findDocumentForSession(session, documentId)
    if (!doc) return { reason: 'gone' }
    if (doc.status === 'quarantined') return { reason: 'held' }
    const binned = await moveDocumentToBin(session, documentId)
    return { purgeAfter: new Date(binned.purgeAfter) }
  } catch (error) {
    const reason = refusalOf(error)
    if (reason === 'failed') console.warn(`[bin-run] binning ${documentId} failed:`, error)
    return { reason }
  }
}

async function restoreOne(session: AuthorizedSession, documentId: string): Promise<DocumentBinRefusalReason | null> {
  try {
    await restoreDocumentFromBin(session, documentId)
    return null
  } catch (error) {
    if (isNotInBin(error)) return null
    const reason = refusalOf(error)
    if (reason === 'failed') console.warn(`[bin-run] restoring ${documentId} failed:`, error)
    return reason
  }
}

async function ownWorkingRun(
  session: AuthorizedSession,
  runId: string,
  status: 'binning' | 'restoring'
): Promise<DocumentBinRun | null> {
  const run = await findDocumentBinRun(session.organizationId, runId)
  return run && run.status === status && run.requestedBy === session.userId ? run : null
}

type BinItem = { kind: 'folder' | 'document'; id: string }

function itemsOf(folderIds: readonly string[], documentIds: readonly string[]): BinItem[] {
  return [
    ...folderIds.map((id): BinItem => ({ kind: 'folder', id })),
    ...documentIds.map((id): BinItem => ({ kind: 'document', id })),
  ]
}

export function shelfOfRun(run: Pick<DocumentBinRun, 'scope' | 'projectId' | 'requestedBy'>): DocumentShelf | null {
  if (run.scope === 'project') return run.projectId ? projectShelf(run.projectId) : null
  return run.scope === 'office_shelf' ? OFFICE_SHELF : personalShelf(run.requestedBy)
}

async function binFolder(session: AuthorizedSession, run: DocumentBinRun, folderId: string): Promise<Outcome> {
  const { organizationId } = session
  try {
    const entry = await withTenant({ organizationId }, () => findActiveBinEntry(getDb(), organizationId, folderId))
    if (entry && binnedInRun(run, entry)) return { purgeAfter: entry.purgeAfter }
    if (run.scope === 'personal') {
      const { deletePersonalShelfFolder } = await import('@/lib/personal-shelf/folder-service')
      const outcome = await deletePersonalShelfFolder(session, folderId)
      return outcome.ok ? { purgeAfter: new Date(outcome.result.purgeAfter) } : { reason: 'gone' }
    }
    if (run.scope === 'office_shelf') {
      const { deleteOfficeShelfFolder } = await import('@/lib/office-shelf/folder-service')
      const outcome = await deleteOfficeShelfFolder(session, folderId)
      if (!outcome.ok) return { reason: 'forbidden' }
      return { purgeAfter: 'purgeAfter' in outcome.result ? new Date(outcome.result.purgeAfter) : null }
    }
    if (!run.projectId) return { reason: 'gone' }
    const { deleteProjectFolder } = await import('@/lib/projects/folder-service')
    const binned = await deleteProjectFolder({ projectId: run.projectId, folderId }, session)
    return { purgeAfter: new Date(binned.purgeAfter) }
  } catch (error) {
    const reason = refusalOf(error)
    if (reason === 'failed') console.warn(`[bin-run] binning folder ${folderId} failed:`, error)
    return { reason }
  }
}

async function restoreFolder(session: AuthorizedSession, run: DocumentBinRun, folderId: string): Promise<DocumentBinRefusalReason | null> {
  const shelf = shelfOfRun(run)
  if (!shelf) return 'gone'
  try {
    const { restoreFolderFromBin } = await import('@/lib/projects/folder-bin')
    await restoreFolderFromBin(session, { shelf, folderId })
    return null
  } catch (error) {
    const reason = refusalOf(error)
    const { organizationId } = session
    if (reason === 'gone' && (await withTenant({ organizationId }, () => findLivingFolder(getDb(), shelf, organizationId, folderId)))) return null
    if (reason === 'failed') console.warn(`[bin-run] restoring folder ${folderId} failed:`, error)
    return reason
  }
}

async function asRunRequester(
  session: AuthorizedSession,
  payload: DocumentBinRunPayload,
  status: 'binning' | 'restoring',
  slice: (run: DocumentBinRun) => Promise<JobSliceResult<DocumentBinRunPayload>>
): Promise<JobSliceResult<DocumentBinRunPayload>> {
  return asBinRequester(session, null, async () => {
    const run = await ownWorkingRun(session, payload.runId, status)
    if (!run) return { done: true, payload }
    return asBinRequester(session, shelfOfRun(run), () => slice(run))
  })
}

export function runBinDocumentsSlice(
  session: AuthorizedSession,
  payload: DocumentBinRunPayload
): Promise<JobSliceResult<DocumentBinRunPayload>> {
  return asRunRequester(session, payload, 'binning', (run) => binSlice(session, run, payload))
}

export function runRestoreBinnedDocumentsSlice(
  session: AuthorizedSession,
  payload: DocumentBinRunPayload
): Promise<JobSliceResult<DocumentBinRunPayload>> {
  return asRunRequester(session, payload, 'restoring', (run) => restoreSlice(session, run, payload))
}

async function binSlice(
  session: AuthorizedSession,
  run: DocumentBinRun,
  payload: DocumentBinRunPayload
): Promise<JobSliceResult<DocumentBinRunPayload>> {
  const binnedIds = [...run.binnedIds]
  const binnedFolderIds = [...run.binnedFolderIds]
  const refusals: DocumentBinRefusal[] = [...run.refusals]
  const folderRefusals: FolderBinRefusal[] = [...run.folderRefusals]
  let purgeAfter = run.purgeAfter ? new Date(run.purgeAfter) : null
  const items = itemsOf(run.folderIds, run.documentIds)
  const slice = sliceOf(items, run.cursor)
  for (let item = slice.take(); item !== undefined; item = slice.take()) {
    const outcome = item.kind === 'folder' ? await binFolder(session, run, item.id) : await binOne(session, run, item.id, binnedIds)
    if ('reason' in outcome) {
      if (item.kind === 'folder') folderRefusals.push({ folderId: item.id, reason: outcome.reason })
      else refusals.push({ documentId: item.id, reason: outcome.reason })
      continue
    }
    if (item.kind === 'folder') binnedFolderIds.push(item.id)
    else binnedIds.push(item.id)
    if (outcome.purgeAfter && (!purgeAfter || outcome.purgeAfter < purgeAfter)) purgeAfter = outcome.purgeAfter
  }
  const cursor = slice.next()
  const finished = cursor >= items.length
  const saved = await updateDocumentBinRun(
    session.organizationId,
    run.id,
    ['binning'],
    {
      cursor,
      binnedIds,
      refusals,
      binnedFolderIds,
      folderRefusals,
      purgeAfter,
      ...(finished ? { status: 'binned', finishedAt: new Date() } : {}),
    },
    { cursor: run.cursor }
  )
  return { done: finished || !saved, payload }
}

async function restoreSlice(
  session: AuthorizedSession,
  run: DocumentBinRun,
  payload: DocumentBinRunPayload
): Promise<JobSliceResult<DocumentBinRunPayload>> {
  const items = itemsOf(run.binnedFolderIds, run.binnedIds)
  const ahead = new Set(items.slice(run.cursor).map((item) => item.id))
  const restoredIds = [...run.restoredIds]
  const restoredFolderIds = [...run.restoredFolderIds]
  const already = new Set([...restoredIds, ...restoredFolderIds])
  const restoreFailures = run.restoreFailures.filter((failure) => !ahead.has(failure.documentId))
  const folderRestoreFailures = run.folderRestoreFailures.filter((failure) => !ahead.has(failure.folderId))
  const slice = sliceOf(items, run.cursor)
  for (let item = slice.take(); item !== undefined; item = slice.take()) {
    if (already.has(item.id)) continue
    if (item.kind === 'folder') {
      const reason = await restoreFolder(session, run, item.id)
      if (reason) folderRestoreFailures.push({ folderId: item.id, reason })
      else restoredFolderIds.push(item.id)
      continue
    }
    const reason = await restoreOne(session, item.id)
    if (reason) restoreFailures.push({ documentId: item.id, reason })
    else restoredIds.push(item.id)
  }
  const cursor = slice.next()
  const finished = cursor >= items.length
  const saved = await updateDocumentBinRun(
    session.organizationId,
    run.id,
    ['restoring'],
    {
      cursor,
      restoredIds,
      restoreFailures,
      restoredFolderIds,
      folderRestoreFailures,
      ...(finished ? { status: 'restored', finishedAt: new Date() } : {}),
    },
    { cursor: run.cursor }
  )
  return { done: finished || !saved, payload }
}
