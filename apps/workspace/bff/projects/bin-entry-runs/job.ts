import 'server-only'
import { isApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import { getDb } from '@/lib/db'
import type { BinEntryRun } from '@/lib/db/schema/bin-entry-runs'
import { withTenant } from '@/lib/db/tenant-context'
import type { DocumentShelf } from '@/lib/documents/shelf'
import type { BinEntryRunPayload, JobSliceResult } from '@/lib/jobs-queue/types'
import { asBinRequester } from '@/lib/projects/bin-requester'
import { restoreDocumentFromBin } from '@/lib/projects/document-bin'
import { shelfOfRun } from '@/lib/projects/document-bin-runs/job'
import { purgeFolderFromBinNow, restoreFolderFromBin } from '@/lib/projects/folder-bin'
import { FOLDER_NAME_TAKEN_REASON } from '@/lib/projects/folder-bin-codes'
import { findActiveBinEntry, type FolderBinPayload } from '@/lib/projects/folder-bin-repository'
import { findBinEntryRun, updateBinEntryRun } from './repository'
import type { BinEntryRefusal, BinEntryRefusalReason, BinEntryRunKind } from './types'

export const BIN_ENTRY_SLICE = 10
export const BIN_ENTRY_SLICE_BUDGET_MS = 120_000

export function binEntryRefusalOf(error: unknown): BinEntryRefusalReason {
  if (!isApiError(error)) return 'failed'
  if (error.status === 403) return 'forbidden'
  if (error.status === 404) return 'gone'
  const reason = (error.details as { reason?: unknown } | undefined)?.reason
  if (error.status === 409 && reason === LEGAL_HOLD_REASON) return 'legal_hold'
  if (error.status === 409 && reason === FOLDER_NAME_TAKEN_REASON) return 'name_taken'
  return 'failed'
}

async function restoreEntry(session: AuthorizedSession, shelf: DocumentShelf, folderId: string): Promise<void> {
  const entry = await withTenant({ organizationId: session.organizationId }, () =>
    findActiveBinEntry(getDb(), session.organizationId, folderId)
  )
  const documentId = (entry?.payload as Partial<FolderBinPayload> | null)?.documentId
  if (documentId) await restoreDocumentFromBin(session, documentId)
  else await restoreFolderFromBin(session, { shelf, folderId })
}

async function workEntry(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  kind: BinEntryRunKind,
  folderId: string
): Promise<BinEntryRefusalReason | null> {
  try {
    if (kind === 'purge') await purgeFolderFromBinNow(session, { shelf, folderId })
    else await restoreEntry(session, shelf, folderId)
    return null
  } catch (error) {
    const reason = binEntryRefusalOf(error)
    if (reason === 'failed') console.warn(`[bin-entry-run] ${kind} of ${folderId} failed:`, error)
    return reason
  }
}

async function workSlice(
  session: AuthorizedSession,
  run: BinEntryRun,
  shelf: DocumentShelf,
  payload: BinEntryRunPayload
): Promise<JobSliceResult<BinEntryRunPayload>> {
  const started = Date.now()
  const doneIds = [...run.doneIds]
  const refusals: BinEntryRefusal[] = [...run.refusals]
  let cursor = run.cursor
  while (cursor < run.entryIds.length && cursor - run.cursor < BIN_ENTRY_SLICE && Date.now() - started <= BIN_ENTRY_SLICE_BUDGET_MS) {
    const folderId = run.entryIds[cursor]
    cursor += 1
    const reason = await workEntry(session, shelf, run.kind, folderId)
    if (reason) refusals.push({ folderId, reason })
    else doneIds.push(folderId)
  }
  const finished = cursor >= run.entryIds.length
  const saved = await updateBinEntryRun(
    session.organizationId,
    run.id,
    ['running'],
    { cursor, doneIds, refusals, ...(finished ? { status: 'done', finishedAt: new Date() } : {}) },
    { cursor: run.cursor }
  )
  return { done: finished || !saved, payload }
}

function runSlice(
  session: AuthorizedSession,
  payload: BinEntryRunPayload,
  kind: BinEntryRunKind
): Promise<JobSliceResult<BinEntryRunPayload>> {
  return asBinRequester(session, null, async () => {
    const run = await findBinEntryRun(session.organizationId, payload.runId)
    if (!run || run.status !== 'running' || run.kind !== kind || run.requestedBy !== session.userId) return { done: true, payload }
    const shelf = shelfOfRun(run)
    if (!shelf) return { done: true, payload }
    return asBinRequester(session, shelf, () => workSlice(session, run, shelf, payload))
  })
}

export function runRestoreBinEntriesSlice(
  session: AuthorizedSession,
  payload: BinEntryRunPayload
): Promise<JobSliceResult<BinEntryRunPayload>> {
  return runSlice(session, payload, 'restore')
}

export function runPurgeBinEntriesSlice(
  session: AuthorizedSession,
  payload: BinEntryRunPayload
): Promise<JobSliceResult<BinEntryRunPayload>> {
  return runSlice(session, payload, 'purge')
}
