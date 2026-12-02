import 'server-only'
import { randomUUID } from 'node:crypto'
import { getTranslations } from '@/i18n/server'
import { filesCopy } from '@/i18n/namespaces/files'
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentCopyRun } from '@/lib/db/schema/document-copy-runs'
import { documentShelf, shelfKey, type DocumentShelf } from '@/lib/documents/shelf'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { findShelfFolder } from '@/lib/documents/shelf-folders'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, requesterOf, type DocumentCopyRunPayload } from '@/lib/jobs-queue/types'
import { copyNameOf } from './naming'
import {
  failStalledDocumentCopyRun,
  findCopyCandidates,
  findDocumentCopyRun,
  insertDocumentCopyRun,
  updateDocumentCopyRun,
  type DocumentCopyRunPatch,
} from './repository'
import {
  DOCUMENT_COPY_RUN_LIFECYCLE,
  isCopyRunWorking,
  type CopyItem,
  type CopyRefusal,
  type DocumentCopyRunStatus,
  type DocumentCopyRunView,
  type ResolveDocumentCopyRun,
  type StartDocumentCopyRun,
} from './types'

export function documentCopyRunView(run: DocumentCopyRun): DocumentCopyRunView {
  const named = new Set([...run.items.map((item) => item.id), ...run.refusals.map((refusal) => refusal.id)])
  return {
    id: run.id,
    status: run.status,
    folderId: run.targetFolderId,
    total: named.size,
    copied: run.copied.map(({ id, copyId, filename, replaced }) => ({ id, copyId, filename, ...(replaced ? { replaced } : {}) })),
    refused: run.refusals,
    conflicts: run.conflicts,
    skipped: run.skippedIds,
    removed: run.removed,
    removeFailed: run.removeFailures,
  }
}

async function shelfOfSelection(session: AuthorizedSession, shelves: readonly (DocumentShelf | null)[]): Promise<DocumentShelf> {
  const [shelf] = shelves
  if (!shelf || shelves.some((other) => !other || shelfKey(other) !== shelfKey(shelf))) {
    throw new BadRequestError('The selected files must all lie on one shelf.')
  }
  if (shelf.kind === 'personal' && shelf.userId !== session.userId) throw new NotFoundError()
  await requireShelfWrite(session, shelf)
  return shelf
}

async function enqueueRun(
  session: AuthorizedSession,
  run: DocumentCopyRun,
  kind: 'copy_items' | 'remove_copied_items',
  from: DocumentCopyRunStatus
): Promise<void> {
  const payload: DocumentCopyRunPayload = { runId: run.id, requester: requesterOf(session) }
  try {
    await enqueueJob({
      kind,
      organizationId: session.organizationId,
      payload,
      priority: BFF_JOB_PRIORITY.interactive,
      jobId: run.jobId ?? undefined,
    })
  } catch (error) {
    await updateDocumentCopyRun(session.organizationId, run.id, [from], { status: 'failed', finishedAt: new Date() })
    throw error
  }
}

export async function startDocumentCopyRun(session: AuthorizedSession, input: StartDocumentCopyRun): Promise<DocumentCopyRunView> {
  const target = input.folderId
  const documentIds = [...new Set(input.documentIds)]
  const docs = await findCopyCandidates(session.organizationId, session.userId, documentIds)
  if (docs.length === 0) throw new NotFoundError('None of the selected files was found.')
  const shelf = await shelfOfSelection(session, docs.map(documentShelf))
  if (target && !(await findShelfFolder(shelf, session.organizationId, target))) throw new NotFoundError('Folder not found')

  const t = await getTranslations(filesCopy)
  const copyWord = t('copyRun.copyWord')
  const items: CopyItem[] = docs.map((doc) => {
    const duplicate = (doc.folderId ?? null) === target
    return { id: doc.id, name: copyNameOf(doc, duplicate, copyWord), ...(duplicate ? { choice: 'keep_both' as const } : {}) }
  })
  const seen = new Set(docs.map((doc) => doc.id))
  const refusals: CopyRefusal[] = documentIds.filter((id) => !seen.has(id)).map((id) => ({ id, reason: 'gone' }))

  const run = await insertDocumentCopyRun({
    organizationId: session.organizationId,
    scope: shelf.kind,
    projectId: shelf.kind === 'project' ? shelf.projectId : null,
    requestedBy: session.userId,
    status: 'copying',
    targetFolderId: target,
    items,
    refusals,
    jobId: randomUUID(),
  })
  await enqueueRun(session, run, 'copy_items', 'copying')
  return documentCopyRunView(run)
}

async function ownRun(session: AuthorizedSession, runId: string): Promise<DocumentCopyRun> {
  const run = await findDocumentCopyRun(session.organizationId, runId)
  if (!run || run.requestedBy !== session.userId) throw new NotFoundError('Run not found')
  return run
}

export async function getDocumentCopyRun(session: AuthorizedSession, runId: string): Promise<DocumentCopyRunView> {
  const run = await ownRun(session, runId)
  if (!isCopyRunWorking(run)) return documentCopyRunView(run)
  const stalled = await failStalledDocumentCopyRun(session.organizationId, run.id)
  return documentCopyRunView(stalled ?? run)
}

export async function resolveDocumentCopyRun(
  session: AuthorizedSession,
  runId: string,
  input: ResolveDocumentCopyRun
): Promise<DocumentCopyRunView> {
  const run = await ownRun(session, runId)
  if (run.status !== 'copied') throw new ConflictError('This copy is not waiting for an answer.')
  const answers = new Map(input.choices.map((answer) => [answer.documentId, answer.choice]))
  const answered = run.conflicts.filter((entry) => answers.has(entry.documentId))
  if (answered.length === 0) throw new ConflictError('None of these files waits for an answer.')
  const nameOf = new Map(run.items.map((item) => [item.id, item.name]))
  const resent: CopyItem[] = []
  const skipped: string[] = []
  for (const { documentId, conflict } of answered) {
    const choice = answers.get(documentId)
    const name = nameOf.get(documentId) ?? conflict.name
    if (choice === 'replace') resent.push({ id: documentId, name, choice, replaces: conflict.existingDocumentId })
    else if (choice === 'keep_both') resent.push({ id: documentId, name, choice })
    else skipped.push(documentId)
  }
  const conflicts = run.conflicts.filter((entry) => !answers.has(entry.documentId))
  const skippedIds = [...run.skippedIds, ...skipped]
  if (resent.length === 0) {
    const saved = await updateDocumentCopyRun(session.organizationId, run.id, ['copied'], { conflicts, skippedIds })
    if (!saved) throw new ConflictError('This copy changed while it was answered.')
    return documentCopyRunView(saved)
  }
  const patch: DocumentCopyRunPatch = {
    status: 'copying',
    items: [...run.items, ...resent],
    conflicts,
    skippedIds,
    jobId: randomUUID(),
    finishedAt: null,
  }
  const resolving = await updateDocumentCopyRun(session.organizationId, run.id, DOCUMENT_COPY_RUN_LIFECYCLE.sourcesOf('resolve'), patch)
  if (!resolving) throw new ConflictError('This copy changed while it was answered.')
  await enqueueRun(session, resolving, 'copy_items', 'copying')
  return documentCopyRunView(resolving)
}

export async function removeDocumentCopyRun(session: AuthorizedSession, runId: string): Promise<DocumentCopyRunView> {
  const run = await ownRun(session, runId)
  if (!run.copied.some((item) => !item.replaced)) throw new ConflictError('This copy made nothing that can be taken back.')
  const removing = await updateDocumentCopyRun(session.organizationId, run.id, DOCUMENT_COPY_RUN_LIFECYCLE.sourcesOf('remove'), {
    status: 'removing',
    removeCursor: 0,
    removed: [],
    removeFailures: [],
    jobId: randomUUID(),
    finishedAt: null,
  })
  if (!removing) throw new ConflictError('This copy is still running.')
  await enqueueRun(session, removing, 'remove_copied_items', 'removing')
  return documentCopyRunView(removing)
}
