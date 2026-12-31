import 'server-only'
import { isApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentMoveRun } from '@/lib/db/schema/document-move-runs'
import { findDocumentForSession } from '@/lib/documents/access'
import { moveDocumentToFolder, type MoveDocumentInput, type MoveDocumentOutcomeResult } from '@/lib/documents/move-to-folder'
import { FOLDER_NAME_TAKEN } from '@/lib/documents/shelf-folders'
import type { DocumentMoveRunPayload, JobSliceResult } from '@/lib/jobs-queue/types'
import { IFC_IN_RESTRICTED_FOLDER } from '@/lib/projects/folder-bin-codes'
import { asRunRequester, shelfOfRun } from '@/lib/projects/run-requester'
import { sliceOf } from '@/lib/projects/run-slice'
import { findDocumentMoveRun, updateDocumentMoveRun } from './repository'
import type { MoveConflict, MovedItem, MoveItem, MoveRefusal, MoveRefusalReason } from './types'

type DocumentOutcome =
  | { moved: MovedItem; placeIn: string | null }
  | { conflict: MoveConflict['conflict'] }
  | { reason: MoveRefusalReason }

export function refusalOf(error: unknown): MoveRefusalReason {
  if (!isApiError(error)) return 'failed'
  if (error.status === 403) return 'forbidden'
  if (error.status === 404) return 'gone'
  const code = (error.details as { code?: unknown } | undefined)?.code
  if (error.status === 409 && code === IFC_IN_RESTRICTED_FOLDER) return 'ifc_restricted'
  return 'failed'
}

export function documentRefusalOf(message: string): MoveRefusalReason {
  if (/not found|moved since/i.test(message)) return 'gone'
  return 'failed'
}

export function folderRefusalOf(message: string): MoveRefusalReason {
  if (message === FOLDER_NAME_TAKEN) return 'name_taken'
  if (/into itself|own subfolder/i.test(message)) return 'into_itself'
  if (/not found/i.test(message)) return 'gone'
  return 'failed'
}

async function liesIn(session: AuthorizedSession, documentId: string, folderId: string | null): Promise<boolean> {
  const document = await findDocumentForSession(session, documentId)
  return document !== null && (document.folderId ?? null) === folderId
}

async function moveDocument(
  session: AuthorizedSession,
  run: DocumentMoveRun,
  item: Pick<MoveItem, 'id' | 'from' | 'choice'>,
  folderId: string | null,
  back: Pick<MoveDocumentInput, 'expectedFolderId' | 'renamed'> = {}
): Promise<DocumentOutcome> {
  try {
    if (run.scope === 'office_shelf') {
      const { assertMoveKeepsOutOfStandards } = await import('@/lib/office-shelf/service')
      await assertMoveKeepsOutOfStandards(session, item.id, folderId)
    }
    const result: MoveDocumentOutcomeResult = await moveDocumentToFolder(
      { documentId: item.id, folderId, onConflict: item.choice, ...back },
      session,
      { deferPlacement: true }
    )
    if (!result.ok) {
      if (result.conflict) return { conflict: result.conflict }
      const there = result.movedSince && (await liesIn(session, item.id, folderId))
      return there ? { moved: { kind: 'document', id: item.id, from: item.from }, placeIn: null } : { reason: documentRefusalOf(result.error) }
    }
    const renamed = item.choice === 'keep_both' && result.document.filename ? { filename: result.document.filename } : {}
    const renamedFrom = result.renamedFrom ? { renamedFrom: result.renamedFrom } : {}
    const replaced = result.replacedInto ? { replacedInto: result.replacedInto } : {}
    return {
      moved: { kind: 'document', id: item.id, from: item.from, ...renamed, ...renamedFrom, ...replaced },
      placeIn: result.placementDue?.projectId ?? null,
    }
  } catch (error) {
    const reason = refusalOf(error)
    if (reason === 'failed') console.warn(`[move-run] moving document ${item.id} failed:`, error)
    return { reason }
  }
}

async function returnDocument(session: AuthorizedSession, run: DocumentMoveRun, item: MovedItem): Promise<DocumentOutcome> {
  const back = (names: Pick<MoveDocumentInput, 'renamed'>) =>
    moveDocument(session, run, { id: item.id, from: run.targetFolderId }, item.from, { expectedFolderId: run.targetFolderId, ...names })
  if (!item.renamedFrom || !item.filename) return back({})
  const underOldName = await back({ renamed: { from: item.renamedFrom, to: item.filename } })
  return 'conflict' in underOldName ? back({}) : underOldName
}

async function moveFolder(
  session: AuthorizedSession,
  run: DocumentMoveRun,
  folderId: string,
  parentId: string | null,
  byAgent: boolean
): Promise<MoveRefusalReason | null> {
  try {
    const outcome = await folderMoveOf(session, run, folderId, parentId, byAgent)
    return outcome.ok ? null : folderRefusalOf(outcome.error)
  } catch (error) {
    const reason = refusalOf(error)
    if (reason === 'failed') console.warn(`[move-run] moving folder ${folderId} failed:`, error)
    return reason
  }
}

async function folderMoveOf(
  session: AuthorizedSession,
  run: DocumentMoveRun,
  folderId: string,
  parentId: string | null,
  byAgent: boolean
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (run.scope === 'project' && run.projectId) {
    const { updateProjectFolder } = await import('@/lib/projects/folder-service')
    return updateProjectFolder({ projectId: run.projectId, folderId, parentId, ...(byAgent ? { byAgent } : {}) }, session)
  }
  if (run.scope === 'office_shelf') {
    const { updateOfficeShelfFolder } = await import('@/lib/office-shelf/folder-service')
    return updateOfficeShelfFolder(session, { folderId, parentId })
  }
  const { updatePersonalShelfFolder } = await import('@/lib/personal-shelf/folder-service')
  return updatePersonalShelfFolder(session, { folderId, parentId })
}

async function placeMoved(organizationId: string, projectIds: ReadonlySet<string>): Promise<void> {
  if (projectIds.size === 0) return
  const { placeProjectDocuments } = await import('@/lib/projects/collection-placement')
  for (const projectId of projectIds) {
    try {
      await placeProjectDocuments(organizationId, projectId)
    } catch (error) {
      console.warn(`[move-run] placement of project ${projectId} failed; the placement sweep finishes it`, error)
    }
  }
}

async function ownWorkingRun(
  session: AuthorizedSession,
  runId: string,
  status: 'moving' | 'returning'
): Promise<DocumentMoveRun | null> {
  const run = await findDocumentMoveRun(session.organizationId, runId)
  return run && run.status === status && run.requestedBy === session.userId ? run : null
}

async function workRun(
  session: AuthorizedSession,
  payload: DocumentMoveRunPayload,
  status: 'moving' | 'returning',
  slice: (session: AuthorizedSession, run: DocumentMoveRun, payload: DocumentMoveRunPayload) => Promise<JobSliceResult<DocumentMoveRunPayload>>
): Promise<JobSliceResult<DocumentMoveRunPayload>> {
  const run = await ownWorkingRun(session, payload.runId, status)
  if (!run) return { done: true, payload }
  return asRunRequester(session, [shelfOfRun(run)], () => slice(session, run, payload))
}

export function runMoveItemsSlice(
  session: AuthorizedSession,
  payload: DocumentMoveRunPayload
): Promise<JobSliceResult<DocumentMoveRunPayload>> {
  return workRun(session, payload, 'moving', moveSlice)
}

async function moveSlice(
  session: AuthorizedSession,
  run: DocumentMoveRun,
  payload: DocumentMoveRunPayload
): Promise<JobSliceResult<DocumentMoveRunPayload>> {
  const moved = [...run.moved]
  const refusals: MoveRefusal[] = [...run.refusals]
  const conflicts: MoveConflict[] = [...run.conflicts]
  const placeIn = new Set<string>()
  const slice = sliceOf(run.items, run.cursor)
  for (let item = slice.take(); item !== undefined; item = slice.take()) {
    if (item.kind === 'folder') {
      const reason = await moveFolder(session, run, item.id, run.targetFolderId, payload.byAgent === true)
      if (reason) refusals.push({ kind: 'folder', id: item.id, reason })
      else moved.push({ kind: 'folder', id: item.id, from: item.from })
      continue
    }
    const outcome = await moveDocument(session, run, item, run.targetFolderId)
    if ('conflict' in outcome) conflicts.push({ documentId: item.id, conflict: outcome.conflict })
    else if ('reason' in outcome) refusals.push({ kind: 'document', id: item.id, reason: outcome.reason })
    else {
      moved.push(outcome.moved)
      if (outcome.placeIn) placeIn.add(outcome.placeIn)
    }
  }
  await placeMoved(session.organizationId, placeIn)
  const cursor = slice.next()
  const finished = cursor >= run.items.length
  const saved = await updateDocumentMoveRun(
    session.organizationId,
    run.id,
    ['moving'],
    { cursor, moved, refusals, conflicts, ...(finished ? { status: 'moved', finishedAt: new Date() } : {}) },
    { cursor: run.cursor }
  )
  return { done: finished || !saved, payload }
}

export function runReturnMovedItemsSlice(
  session: AuthorizedSession,
  payload: DocumentMoveRunPayload
): Promise<JobSliceResult<DocumentMoveRunPayload>> {
  return workRun(session, payload, 'returning', returnSlice)
}

async function returnSlice(
  session: AuthorizedSession,
  run: DocumentMoveRun,
  payload: DocumentMoveRunPayload
): Promise<JobSliceResult<DocumentMoveRunPayload>> {
  const returned = [...run.returned]
  const returnFailures: MoveRefusal[] = [...run.returnFailures]
  const placeIn = new Set<string>()
  const slice = sliceOf(run.moved, run.returnCursor)
  for (let item = slice.take(); item !== undefined; item = slice.take()) {
    if (item.replacedInto) continue
    if (item.kind === 'folder') {
      const reason = await moveFolder(session, run, item.id, item.from, payload.byAgent === true)
      if (reason) returnFailures.push({ kind: 'folder', id: item.id, reason })
      else returned.push(item)
      continue
    }
    const outcome = await returnDocument(session, run, item)
    if ('conflict' in outcome) returnFailures.push({ kind: 'document', id: item.id, reason: 'name_taken' })
    else if ('reason' in outcome) returnFailures.push({ kind: 'document', id: item.id, reason: outcome.reason })
    else {
      returned.push(item)
      if (outcome.placeIn) placeIn.add(outcome.placeIn)
    }
  }
  await placeMoved(session.organizationId, placeIn)
  const returnCursor = slice.next()
  const finished = returnCursor >= run.moved.length
  const saved = await updateDocumentMoveRun(
    session.organizationId,
    run.id,
    ['returning'],
    { returnCursor, returned, returnFailures, ...(finished ? { status: 'returned', finishedAt: new Date() } : {}) },
    { returnCursor: run.returnCursor }
  )
  return { done: finished || !saved, payload }
}
