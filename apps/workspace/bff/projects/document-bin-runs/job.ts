import 'server-only'
import { isApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import type { DocumentBinRun } from '@/lib/db/schema/document-bin-runs'
import { findDocumentForSession } from '@/lib/documents/access'
import type { DocumentBinRunPayload, JobSliceResult } from '@/lib/jobs-queue/types'
import { moveDocumentToBin, restoreDocumentFromBin } from '@/lib/projects/document-bin'
import { findDocumentBinRun, updateDocumentBinRun } from './repository'
import type { DocumentBinRefusal, DocumentBinRefusalReason, DocumentBinRunScope } from './types'

export const BIN_SLICE_DOCUMENTS = 10
export const BIN_SLICE_BUDGET_MS = 120_000

type Outcome = { purgeAfter: Date | null } | { reason: DocumentBinRefusalReason }

export function refusalOf(error: unknown): DocumentBinRefusalReason {
  if (!isApiError(error)) return 'failed'
  if (error.status === 403) return 'forbidden'
  if (error.status === 404) return 'gone'
  const reason = (error.details as { reason?: unknown } | undefined)?.reason
  if (error.status === 409 && reason === LEGAL_HOLD_REASON) return 'legal_hold'
  return 'failed'
}

async function binOne(session: AuthorizedSession, scope: DocumentBinRunScope, documentId: string): Promise<Outcome> {
  try {
    if (scope === 'personal') {
      const { deletePersonalShelfDocument } = await import('@/lib/personal-shelf/service')
      await deletePersonalShelfDocument(session, documentId)
      return { purgeAfter: null }
    }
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

function sliceOf<T>(items: readonly T[], from: number): { take: () => T | undefined; next: () => number } {
  const started = Date.now()
  let at = from
  return {
    take: () => {
      if (at >= items.length || at - from >= BIN_SLICE_DOCUMENTS || Date.now() - started > BIN_SLICE_BUDGET_MS) return undefined
      at += 1
      return items[at - 1]
    },
    next: () => at,
  }
}

export async function runBinDocumentsSlice(
  session: AuthorizedSession,
  payload: DocumentBinRunPayload
): Promise<JobSliceResult<DocumentBinRunPayload>> {
  const run = await ownWorkingRun(session, payload.runId, 'binning')
  if (!run) return { done: true, payload }
  const binnedIds = [...run.binnedIds]
  const refusals: DocumentBinRefusal[] = [...run.refusals]
  let purgeAfter = run.purgeAfter ? new Date(run.purgeAfter) : null
  const slice = sliceOf(run.documentIds, run.cursor)
  for (let documentId = slice.take(); documentId !== undefined; documentId = slice.take()) {
    const outcome = await binOne(session, run.scope, documentId)
    if ('reason' in outcome) {
      refusals.push({ documentId, reason: outcome.reason })
      continue
    }
    binnedIds.push(documentId)
    if (outcome.purgeAfter && (!purgeAfter || outcome.purgeAfter < purgeAfter)) purgeAfter = outcome.purgeAfter
  }
  const cursor = slice.next()
  const finished = cursor >= run.documentIds.length
  const saved = await updateDocumentBinRun(
    session.organizationId,
    run.id,
    ['binning'],
    { cursor, binnedIds, refusals, purgeAfter, ...(finished ? { status: 'binned', finishedAt: new Date() } : {}) },
    { cursor: run.cursor }
  )
  return { done: finished || !saved, payload }
}

export async function runRestoreBinnedDocumentsSlice(
  session: AuthorizedSession,
  payload: DocumentBinRunPayload
): Promise<JobSliceResult<DocumentBinRunPayload>> {
  const run = await ownWorkingRun(session, payload.runId, 'restoring')
  if (!run) return { done: true, payload }
  const restoredIds = [...run.restoredIds]
  const already = new Set(restoredIds)
  const restoreFailures = run.restoreFailures.filter((failure) => !run.binnedIds.slice(run.cursor).includes(failure.documentId))
  const slice = sliceOf(run.binnedIds, run.cursor)
  for (let documentId = slice.take(); documentId !== undefined; documentId = slice.take()) {
    if (already.has(documentId)) continue
    const reason = await restoreOne(session, documentId)
    if (reason) restoreFailures.push({ documentId, reason })
    else restoredIds.push(documentId)
  }
  const cursor = slice.next()
  const finished = cursor >= run.binnedIds.length
  const saved = await updateDocumentBinRun(
    session.organizationId,
    run.id,
    ['restoring'],
    { cursor, restoredIds, restoreFailures, ...(finished ? { status: 'restored', finishedAt: new Date() } : {}) },
    { cursor: run.cursor }
  )
  return { done: finished || !saved, payload }
}
