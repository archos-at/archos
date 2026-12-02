import 'server-only'
import { isApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import type { DocumentCopyRun } from '@/lib/db/schema/document-copy-runs'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { verdictPasses } from '@/lib/documents/document-reader'
import { NameConflictError } from '@/lib/documents/name-conflict'
import { OFFICE_SHELF, personalShelf, projectShelf, type DocumentShelf } from '@/lib/documents/shelf'
import { uploadToShelf, type UploadConflictPolicy, type UploadDocumentResult } from '@/lib/documents/shelf-upload'
import { storedFileOf } from '@/lib/documents/stored-copy'
import type { DocumentCopyRunPayload, JobSliceResult } from '@/lib/jobs-queue/types'
import { IFC_IN_RESTRICTED_FOLDER } from '@/lib/projects/folder-bin-codes'
import { findDocumentCopyRun, updateDocumentCopyRun } from './repository'
import type { CopiedItem, CopyConflict, CopyItem, CopyRefusal, CopyRefusalReason } from './types'

export const COPY_SLICE_ITEMS = 10
export const COPY_SLICE_BUDGET_MS = 120_000

type CopyOutcome = { copied: CopiedItem } | { conflict: CopyConflict['conflict'] } | { skipped: true } | { reason: CopyRefusalReason }

export function copyRefusalOf(error: unknown): CopyRefusalReason {
  if (!isApiError(error)) return 'failed'
  if (error.status === 403) return 'forbidden'
  if (error.status === 404) return 'gone'
  const details = error.details as { code?: unknown; reason?: unknown } | undefined
  if (error.status === 409 && details?.code === IFC_IN_RESTRICTED_FOLDER) return 'ifc_restricted'
  if (error.status === 409 && details?.reason === LEGAL_HOLD_REASON) return 'legal_hold'
  return 'failed'
}

function shelfOf(run: DocumentCopyRun): DocumentShelf {
  if (run.scope === 'project' && run.projectId) return projectShelf(run.projectId)
  if (run.scope === 'office_shelf') return OFFICE_SHELF
  return personalShelf(run.requestedBy)
}

function isHeld(source: Pick<Document, 'status' | 'screeningOutcome'>): boolean {
  return source.status === 'quarantined' || (source.screeningOutcome !== null && !verdictPasses(source))
}

async function storeCopy(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  file: File,
  onConflict: UploadConflictPolicy
): Promise<UploadDocumentResult> {
  const folderId = run.targetFolderId
  if (run.scope !== 'office_shelf') return uploadToShelf(session, shelfOf(run), { file, folderId, onConflict })
  const { uploadOfficeShelfDocument } = await import('@/lib/office-shelf/service')
  return uploadOfficeShelfDocument(session, file, undefined, { folderId, onConflict })
}

async function copyDocument(session: AuthorizedSession, run: DocumentCopyRun, item: CopyItem): Promise<CopyOutcome> {
  try {
    const source = await getAccessibleDocument(session, item.id)
    if (isHeld(source)) return { reason: 'held' }
    if (!source.storageKey) return { reason: 'gone' }
    const { refuseLicensedFileForAgent } = await import('@/lib/base-knowledge/door-guard')
    await refuseLicensedFileForAgent(session, item.id)
    if (run.scope === 'office_shelf') {
      const { assertMoveKeepsOutOfStandards } = await import('@/lib/office-shelf/service')
      await assertMoveKeepsOutOfStandards(session, item.id, run.targetFolderId)
    }
    const file = await storedFileOf(source, item.name)
    const result = await storeCopy(session, run, file, item.choice ?? 'refuse')
    if (result.skipped || result.unchanged) return { skipped: true }
    const replaced = item.replaces !== undefined && result.documentId === item.replaces
    return { copied: { id: item.id, copyId: result.documentId, filename: result.filename, ...(replaced ? { replaced: true as const } : {}) } }
  } catch (error) {
    if (error instanceof NameConflictError) return { conflict: error.conflict }
    const reason = copyRefusalOf(error)
    if (reason === 'failed') console.warn(`[copy-run] copying document ${item.id} failed:`, error)
    return { reason }
  }
}

async function removeCopy(session: AuthorizedSession, copyId: string): Promise<CopyRefusalReason | null> {
  try {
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

function sliceOf<T>(items: readonly T[], from: number): { take: () => T | undefined; next: () => number } {
  const started = Date.now()
  let at = from
  return {
    take: () => {
      if (at >= items.length || at - from >= COPY_SLICE_ITEMS || Date.now() - started > COPY_SLICE_BUDGET_MS) return undefined
      at += 1
      return items[at - 1]
    },
    next: () => at,
  }
}

export async function runCopyItemsSlice(
  session: AuthorizedSession,
  payload: DocumentCopyRunPayload
): Promise<JobSliceResult<DocumentCopyRunPayload>> {
  const run = await ownWorkingRun(session, payload.runId, 'copying')
  if (!run) return { done: true, payload }
  const copied = [...run.copied]
  const refusals: CopyRefusal[] = [...run.refusals]
  const conflicts: CopyConflict[] = [...run.conflicts]
  const skippedIds = [...run.skippedIds]
  const slice = sliceOf(run.items, run.cursor)
  for (let item = slice.take(); item !== undefined; item = slice.take()) {
    const outcome = await copyDocument(session, run, item)
    if ('conflict' in outcome) conflicts.push({ documentId: item.id, conflict: outcome.conflict })
    else if ('reason' in outcome) refusals.push({ id: item.id, reason: outcome.reason })
    else if ('skipped' in outcome) skippedIds.push(item.id)
    else copied.push(outcome.copied)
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

export async function runRemoveCopiedItemsSlice(
  session: AuthorizedSession,
  payload: DocumentCopyRunPayload
): Promise<JobSliceResult<DocumentCopyRunPayload>> {
  const run = await ownWorkingRun(session, payload.runId, 'removing')
  if (!run) return { done: true, payload }
  const removed = [...run.removed]
  const removeFailures: CopyRefusal[] = [...run.removeFailures]
  const slice = sliceOf(run.copied, run.removeCursor)
  for (let item = slice.take(); item !== undefined; item = slice.take()) {
    if (item.replaced) continue
    const reason = await removeCopy(session, item.copyId)
    if (reason) removeFailures.push({ id: item.copyId, reason })
    else removed.push(item.copyId)
  }
  const removeCursor = slice.next()
  const finished = removeCursor >= run.copied.length
  const saved = await updateDocumentCopyRun(
    session.organizationId,
    run.id,
    ['removing'],
    { removeCursor, removed, removeFailures, ...(finished ? { status: 'removed', finishedAt: new Date() } : {}) },
    { removeCursor: run.removeCursor }
  )
  return { done: finished || !saved, payload }
}
