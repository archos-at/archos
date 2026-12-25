import 'server-only'
import { randomUUID } from 'node:crypto'
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentBinRun } from '@/lib/db/schema/document-bin-runs'
import { computePurgeAfter, folderGraceDays } from '@/lib/deletion/policy'
import { documentShelf, shelfKey, type DocumentShelf } from '@/lib/documents/shelf'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, requesterOf, type DocumentBinRunPayload } from '@/lib/jobs-queue/types'
import { binPolicyOf } from '@/lib/projects/bin-shelf'
import type { RunPatch } from '@/lib/projects/run-store'
import {
  countPagesBinnedAlong,
  failStalledDocumentBinRun,
  findBinCandidates,
  findFolderCandidates,
  findDocumentBinRun,
  insertDocumentBinRun,
  updateDocumentBinRun,
  type BinCandidate,
  type FolderCandidate,
} from './repository'
import {
  DOCUMENT_BIN_RUN_LIFECYCLE,
  isBinRunWorking,
  type DocumentBinRefusal,
  type DocumentBinRunStatus,
  type DocumentBinRunView,
  type DocumentBinTerms,
  type FolderBinRefusal,
  type StartDocumentBinRun,
} from './types'

export function documentBinRunView(run: DocumentBinRun, subpages = 0): DocumentBinRunView {
  const listed = new Set(run.documentIds)
  const listedFolders = new Set(run.folderIds)
  const unlisted =
    run.refusals.filter((refusal) => !listed.has(refusal.documentId)).length +
    run.folderRefusals.filter((refusal) => !listedFolders.has(refusal.folderId)).length
  return {
    id: run.id,
    status: run.status,
    total: run.folderIds.length + run.documentIds.length + unlisted,
    done: run.cursor + unlisted,
    binned: run.binnedIds,
    refused: run.refusals,
    restored: run.restoredIds,
    restoreFailed: run.restoreFailures,
    restorableUntil: run.purgeAfter ? new Date(run.purgeAfter).toISOString() : null,
    subpages,
    folders: {
      binned: run.binnedFolderIds,
      refused: run.folderRefusals,
      restored: run.restoredFolderIds,
      restoreFailed: run.folderRestoreFailures,
    },
  }
}

export function documentBinTerms(now: Date = new Date()): DocumentBinTerms {
  return { restorableUntil: computePurgeAfter(now, folderGraceDays()).toISOString() }
}

async function shelfOfSelection(session: AuthorizedSession, docs: readonly BinCandidate[], folders: readonly FolderCandidate[]): Promise<DocumentShelf> {
  const shelves = [...docs, ...folders].map(documentShelf)
  const [shelf] = shelves
  if (!shelf || shelves.some((other) => !other || shelfKey(other) !== shelfKey(shelf))) {
    throw new BadRequestError('The selected files and folders must all lie on one shelf.')
  }
  await binPolicyOf(shelf).assertMayDelete(session, folders.length === 0 ? docs : [])
  return shelf
}

async function enqueueRun(
  session: AuthorizedSession,
  run: DocumentBinRun,
  kind: 'bin_documents' | 'restore_binned_documents',
  revert: { from: DocumentBinRunStatus; patch: RunPatch<DocumentBinRun> }
): Promise<void> {
  const payload: DocumentBinRunPayload = { runId: run.id, requester: requesterOf(session) }
  try {
    await enqueueJob({
      kind,
      organizationId: session.organizationId,
      payload,
      priority: BFF_JOB_PRIORITY.interactive,
      jobId: run.jobId ?? undefined,
    })
  } catch (error) {
    await updateDocumentBinRun(session.organizationId, run.id, [revert.from], revert.patch)
    throw error
  }
}

export async function startDocumentBinRun(session: AuthorizedSession, input: StartDocumentBinRun): Promise<DocumentBinRunView> {
  const requested = [...new Set(input.documentIds ?? [])]
  const requestedFolders = [...new Set(input.folderIds ?? [])]
  const found = await findBinCandidates(session.organizationId, session.userId, requested)
  const foundFolders = await findFolderCandidates(session.organizationId, requestedFolders)
  if (found.length + foundFolders.length === 0) throw new NotFoundError('None of the selected files was found.')
  const shelf = await shelfOfSelection(session, found, foundFolders)
  const visible = new Set(found.map((doc) => doc.id))
  const livingFolders = new Set(foundFolders.map((folder) => folder.id))
  const run = await insertDocumentBinRun({
    organizationId: session.organizationId,
    scope: shelf.kind,
    projectId: shelf.kind === 'project' ? shelf.projectId : null,
    requestedBy: session.userId,
    status: 'binning',
    documentIds: requested.filter((id) => visible.has(id)),
    refusals: requested.filter((id) => !visible.has(id)).map((documentId): DocumentBinRefusal => ({ documentId, reason: 'gone' })),
    folderIds: requestedFolders.filter((id) => livingFolders.has(id)),
    folderRefusals: requestedFolders.filter((id) => !livingFolders.has(id)).map((folderId): FolderBinRefusal => ({ folderId, reason: 'gone' })),
    jobId: randomUUID(),
  })
  await enqueueRun(session, run, 'bin_documents', { from: 'binning', patch: { status: 'failed', finishedAt: new Date() } })
  return documentBinRunView(run)
}

async function ownRun(session: AuthorizedSession, runId: string): Promise<DocumentBinRun> {
  const run = await findDocumentBinRun(session.organizationId, runId)
  if (!run || run.requestedBy !== session.userId) throw new NotFoundError('Run not found')
  return run
}

export async function getDocumentBinRun(session: AuthorizedSession, runId: string): Promise<DocumentBinRunView> {
  const run = await ownRun(session, runId)
  if (run.status === 'binned') return documentBinRunView(run, await countPagesBinnedAlong(session.organizationId, run.binnedIds))
  if (!isBinRunWorking(run)) return documentBinRunView(run)
  const stalled = await failStalledDocumentBinRun(session.organizationId, run.id)
  return documentBinRunView(stalled ?? run)
}

export async function restoreDocumentBinRun(session: AuthorizedSession, runId: string): Promise<DocumentBinRunView> {
  const run = await ownRun(session, runId)
  const restored = new Set([...run.restoredIds, ...run.restoredFolderIds])
  if (![...run.binnedFolderIds, ...run.binnedIds].some((id) => !restored.has(id))) throw new ConflictError('No file of this delete is in the bin.')
  const restoring = await updateDocumentBinRun(session.organizationId, run.id, DOCUMENT_BIN_RUN_LIFECYCLE.sourcesOf('restore'), {
    status: 'restoring',
    cursor: 0,
    jobId: randomUUID(),
    finishedAt: null,
  })
  if (!restoring) throw new ConflictError('This delete is still running.')
  await enqueueRun(session, restoring, 'restore_binned_documents', {
    from: 'restoring',
    patch: { status: 'failed', finishedAt: new Date() },
  })
  return documentBinRunView(restoring)
}
