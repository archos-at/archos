import 'server-only'
import { randomUUID } from 'node:crypto'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { BinEntryRun } from '@/lib/db/schema/bin-entry-runs'
import { DELETION_LIFECYCLE } from '@/lib/db/schema/deletion-queue'
import { OFFICE_SHELF, personalShelf, projectShelf, shelfProjectId, type DocumentShelf } from '@/lib/documents/shelf'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, requesterOf, type BinEntryRunPayload } from '@/lib/jobs-queue/types'
import { binPolicyOf } from '@/lib/projects/bin-shelf'
import { listPurgeableBinEntries, listReadableBinEntries } from '@/lib/projects/folder-bin'
import { failStalledBinEntryRun, findBinEntryRun, insertBinEntryRun, updateBinEntryRun } from './repository'
import { isBinEntryRunWorking, type BinEntryRefusal, type BinEntryRunView, type StartBinEntryRun } from './types'

export const BIN_EMPTY_REASON = 'bin-empty'

const RESTORABLE: readonly string[] = DELETION_LIFECYCLE.sourcesOf('restore')

export function binEntryRunView(run: BinEntryRun): BinEntryRunView {
  const listed = new Set(run.entryIds)
  const unlisted = run.refusals.filter((refusal) => !listed.has(refusal.folderId)).length
  return {
    id: run.id,
    kind: run.kind,
    status: run.status,
    total: run.entryIds.length + unlisted,
    done: run.cursor + unlisted,
    completed: run.doneIds,
    refused: run.refusals,
  }
}

function shelfOfRequest(session: AuthorizedSession, input: StartBinEntryRun): DocumentShelf {
  switch (input.scope) {
    case 'project':
      if (!input.projectId) throw new NotFoundError('Project not found')
      return projectShelf(input.projectId)
    case 'office_shelf':
      return OFFICE_SHELF
    case 'personal':
      return personalShelf(session.userId)
  }
}

async function entriesOf(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  input: StartBinEntryRun
): Promise<{ entryIds: string[]; refusals: BinEntryRefusal[] }> {
  const policy = binPolicyOf(shelf)
  const access = await policy.access(session)
  if (input.kind === 'purge') {
    await policy.assertMayPurge(session)
    const entries = await listPurgeableBinEntries(session.organizationId, shelf, access)
    if (entries.length === 0) throw new ConflictError('The bin holds nothing you may delete for good.', { reason: BIN_EMPTY_REASON })
    return { entryIds: entries.map((entry) => entry.folderId), refusals: [] }
  }
  if (!(await access.mayRestore({ isPage: true }))) throw new ForbiddenError('You may not restore from this bin.')
  const restorable = new Set(
    (await listReadableBinEntries(session.organizationId, shelf, access, RESTORABLE)).map((entry) => entry.folderId)
  )
  const requested = [...new Set(input.folderIds ?? [])]
  const entryIds = requested.filter((id) => restorable.has(id))
  if (entryIds.length === 0) throw new NotFoundError('None of the selected entries is in the bin.')
  return {
    entryIds,
    refusals: requested.filter((id) => !restorable.has(id)).map((folderId): BinEntryRefusal => ({ folderId, reason: 'gone' })),
  }
}

export async function startBinEntryRun(session: AuthorizedSession, input: StartBinEntryRun): Promise<BinEntryRunView> {
  const shelf = shelfOfRequest(session, input)
  const { entryIds, refusals } = await entriesOf(session, shelf, input)
  const run = await insertBinEntryRun({
    organizationId: session.organizationId,
    scope: shelf.kind,
    projectId: shelfProjectId(shelf),
    requestedBy: session.userId,
    kind: input.kind,
    status: 'running',
    entryIds,
    refusals,
    jobId: randomUUID(),
  })
  const payload: BinEntryRunPayload = { runId: run.id, requester: requesterOf(session) }
  try {
    await enqueueJob({
      kind: input.kind === 'purge' ? 'purge_bin_entries' : 'restore_bin_entries',
      organizationId: session.organizationId,
      payload,
      priority: BFF_JOB_PRIORITY.interactive,
      jobId: run.jobId ?? undefined,
    })
  } catch (error) {
    await updateBinEntryRun(session.organizationId, run.id, ['running'], { status: 'failed', finishedAt: new Date() })
    throw error
  }
  return binEntryRunView(run)
}

export async function getBinEntryRun(session: AuthorizedSession, runId: string): Promise<BinEntryRunView> {
  const run = await findBinEntryRun(session.organizationId, runId)
  if (!run || run.requestedBy !== session.userId) throw new NotFoundError('Run not found')
  if (!isBinEntryRunWorking(run)) return binEntryRunView(run)
  const stalled = await failStalledBinEntryRun(session.organizationId, run.id)
  return binEntryRunView(stalled ?? run)
}
