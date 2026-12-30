import 'server-only'
import { randomUUID } from 'node:crypto'
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentMoveRun } from '@/lib/db/schema/document-move-runs'
import { documentShelf, shelfKey, type DocumentShelf } from '@/lib/documents/shelf'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { requirePersonalShelfDoor } from '@/lib/documents/personal-shelf-door'
import { findShelfFolder } from '@/lib/documents/shelf-folders'
import { areOfficePages } from '@/lib/office-shelf/office-pages'
import { callDecisionSource } from '@/lib/agent-api/person-decision'
import { requirePersonForAccessChange } from '@/lib/projects/folder-service'
import type { RunPatch } from '@/lib/projects/run-store'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, requesterOf, type DocumentMoveRunPayload } from '@/lib/jobs-queue/types'
import {
  failStalledDocumentMoveRun,
  findBinCandidates,
  findDocumentMoveRun,
  findFolderCandidates,
  insertDocumentMoveRun,
  updateDocumentMoveRun,
  type BinCandidate,
  type FolderCandidate,
} from './repository'
import {
  DOCUMENT_MOVE_RUN_LIFECYCLE,
  isMoveRunWorking,
  type DocumentMoveRunStatus,
  type DocumentMoveRunView,
  type MoveItem,
  type MoveRefusal,
  type ResolveDocumentMoveRun,
  type StartDocumentMoveRun,
} from './types'

export function documentMoveRunView(run: DocumentMoveRun): DocumentMoveRunView {
  const named = new Set([...run.items.map((item) => item.id), ...run.refusals.map((refusal) => refusal.id)])
  return {
    id: run.id,
    status: run.status,
    folderId: run.targetFolderId,
    total: named.size,
    moved: run.moved.map(({ kind, id, filename, replacedInto }) => ({
      kind,
      id,
      ...(filename ? { filename } : {}),
      ...(replacedInto ? { replacedInto } : {}),
    })),
    refused: run.refusals,
    conflicts: run.conflicts,
    skipped: run.skippedIds,
    returned: run.returned.map(({ kind, id }) => ({ kind, id })),
    returnFailed: run.returnFailures,
  }
}

async function shelfOfSelection(session: AuthorizedSession, docs: readonly BinCandidate[], folders: readonly FolderCandidate[]): Promise<DocumentShelf> {
  const shelves = [...docs, ...folders].map(documentShelf)
  const [shelf] = shelves
  if (!shelf || shelves.some((other) => !other || shelfKey(other) !== shelfKey(shelf))) {
    throw new BadRequestError('The selected files and folders must all lie on one shelf.')
  }
  if (shelf.kind === 'personal' && shelf.userId !== session.userId) throw new NotFoundError()
  await requireShelfWrite(session, shelf, async () => folders.length === 0 && (await areOfficePages(docs)))
  return shelf
}

const insideOf = (path: string, folderPath: string): boolean => path === folderPath || path.startsWith(`${folderPath}/`)

async function enqueueRun(
  session: AuthorizedSession,
  run: DocumentMoveRun,
  kind: 'move_items' | 'return_moved_items',
  revert: { from: DocumentMoveRunStatus; patch: RunPatch<DocumentMoveRun> }
): Promise<void> {
  const payload: DocumentMoveRunPayload = { runId: run.id, requester: requesterOf(session), ...(callDecisionSource() === 'agent' ? { byAgent: true } : {}) }
  try {
    await enqueueJob({
      kind,
      organizationId: session.organizationId,
      payload,
      priority: BFF_JOB_PRIORITY.interactive,
      jobId: run.jobId ?? undefined,
    })
  } catch (error) {
    await updateDocumentMoveRun(session.organizationId, run.id, [revert.from], revert.patch)
    throw error
  }
}

export async function startDocumentMoveRun(session: AuthorizedSession, input: StartDocumentMoveRun): Promise<DocumentMoveRunView> {
  const target = input.folderId
  const documentIds = [...new Set(input.items.filter((item) => item.kind === 'document').map((item) => item.id))]
  const folderIds = [...new Set(input.items.filter((item) => item.kind === 'folder').map((item) => item.id))]
  const docs = await findBinCandidates(session.organizationId, session.userId, documentIds)
  const folders = await findFolderCandidates(session.organizationId, folderIds)
  if (docs.length + folders.length === 0) throw new NotFoundError('None of the selected files or folders was found.')
  const shelf = await shelfOfSelection(session, docs, folders)
  const targetPath = target ? (await findShelfFolder(shelf, session.organizationId, target))?.path : ''
  if (targetPath === undefined) throw new NotFoundError('Folder not found')

  const refusals: MoveRefusal[] = []
  const items: MoveItem[] = []
  for (const folder of folders) {
    if ((folder.parentId ?? null) === target) continue
    if (target && insideOf(targetPath, folder.path)) refusals.push({ kind: 'folder', id: folder.id, reason: 'into_itself' })
    else items.push({ kind: 'folder', id: folder.id, from: folder.parentId ?? null })
  }
  for (const doc of docs) {
    if ((doc.folderId ?? null) !== target) items.push({ kind: 'document', id: doc.id, from: doc.folderId ?? null })
  }
  const seenFolders = new Set(folders.map((folder) => folder.id))
  const seenDocs = new Set(docs.map((doc) => doc.id))
  for (const id of folderIds) if (!seenFolders.has(id)) refusals.push({ kind: 'folder', id, reason: 'gone' })
  for (const id of documentIds) if (!seenDocs.has(id)) refusals.push({ kind: 'document', id, reason: 'gone' })

  if (shelf.kind === 'project') {
    const moves = items.flatMap(({ kind, id }) => (kind === 'folder' ? [{ folderId: id, to: target }] : []))
    await requirePersonForAccessChange(session.organizationId, shelf.projectId, moves)
  }

  const run = await insertDocumentMoveRun({
    organizationId: session.organizationId,
    scope: shelf.kind,
    projectId: shelf.kind === 'project' ? shelf.projectId : null,
    requestedBy: session.userId,
    status: 'moving',
    targetFolderId: target,
    items,
    refusals,
    jobId: randomUUID(),
  })
  await enqueueRun(session, run, 'move_items', { from: 'moving', patch: { status: 'failed', finishedAt: new Date() } })
  return documentMoveRunView(run)
}

async function ownRun(session: AuthorizedSession, runId: string): Promise<DocumentMoveRun> {
  const run = await findDocumentMoveRun(session.organizationId, runId)
  if (!run || run.requestedBy !== session.userId) throw new NotFoundError('Run not found')
  if (run.scope === 'personal') requirePersonalShelfDoor(session)
  return run
}

export async function getDocumentMoveRun(session: AuthorizedSession, runId: string): Promise<DocumentMoveRunView> {
  const run = await ownRun(session, runId)
  if (!isMoveRunWorking(run)) return documentMoveRunView(run)
  const stalled = await failStalledDocumentMoveRun(session.organizationId, run.id)
  return documentMoveRunView(stalled ?? run)
}

export async function resolveDocumentMoveRun(
  session: AuthorizedSession,
  runId: string,
  input: ResolveDocumentMoveRun
): Promise<DocumentMoveRunView> {
  const run = await ownRun(session, runId)
  if (run.status !== 'moved') throw new ConflictError('This move is not waiting for an answer.')
  const answers = new Map(input.choices.map((answer) => [answer.documentId, answer.choice]))
  const answered = run.conflicts.filter((entry) => answers.has(entry.documentId))
  if (answered.length === 0) throw new ConflictError('None of these files waits for an answer.')
  const fromOf = new Map(run.items.map((item) => [item.id, item.from]))
  const resent: MoveItem[] = []
  const skipped: string[] = []
  for (const { documentId } of answered) {
    const choice = answers.get(documentId)
    if (choice === 'replace' || choice === 'keep_both') {
      resent.push({ kind: 'document', id: documentId, from: fromOf.get(documentId) ?? null, choice })
    } else skipped.push(documentId)
  }
  const conflicts = run.conflicts.filter((entry) => !answers.has(entry.documentId))
  const skippedIds = [...run.skippedIds, ...skipped]
  if (resent.length === 0) {
    const saved = await updateDocumentMoveRun(session.organizationId, run.id, ['moved'], { conflicts, skippedIds })
    if (!saved) throw new ConflictError('This move changed while it was answered.')
    return documentMoveRunView(saved)
  }
  const resolving = await updateDocumentMoveRun(session.organizationId, run.id, DOCUMENT_MOVE_RUN_LIFECYCLE.sourcesOf('resolve'), {
    status: 'moving',
    items: [...run.items, ...resent],
    conflicts,
    skippedIds,
    jobId: randomUUID(),
    finishedAt: null,
  })
  if (!resolving) throw new ConflictError('This move changed while it was answered.')
  await enqueueRun(session, resolving, 'move_items', { from: 'moving', patch: { status: 'failed', finishedAt: new Date() } })
  return documentMoveRunView(resolving)
}

export async function returnDocumentMoveRun(session: AuthorizedSession, runId: string): Promise<DocumentMoveRunView> {
  const run = await ownRun(session, runId)
  if (!run.moved.some((item) => !item.replacedInto)) throw new ConflictError('Nothing of this move can be moved back.')
  if (run.projectId) {
    const moves = run.moved.flatMap(({ kind, id, from }) => (kind === 'folder' ? [{ folderId: id, to: from }] : []))
    await requirePersonForAccessChange(session.organizationId, run.projectId, moves)
  }
  const returning = await updateDocumentMoveRun(session.organizationId, run.id, DOCUMENT_MOVE_RUN_LIFECYCLE.sourcesOf('return'), {
    status: 'returning',
    returnCursor: 0,
    returned: [],
    returnFailures: [],
    jobId: randomUUID(),
    finishedAt: null,
  })
  if (!returning) throw new ConflictError('This move is still running.')
  await enqueueRun(session, returning, 'return_moved_items', {
    from: 'returning',
    patch: { status: 'failed', finishedAt: new Date() },
  })
  return documentMoveRunView(returning)
}
