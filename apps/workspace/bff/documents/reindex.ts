import 'server-only'
import { requireProjectAccess } from '@/lib/authz/projects'
import { ForbiddenError } from '@/lib/api/errors'
import { NotFoundError } from '@/lib/api/errors'
import { IN_FLIGHT_DOCUMENT_STATUSES } from './document-status'
import type { AuthorizedSession } from '@/lib/auth/types'
import { listProjectDocumentPage, type DocumentListRow } from './repository'
import { documentDisplayName } from './display-name'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { findOpenJobId } from '@/lib/jobs-queue/repository'
import { emptyCounts, recordJobFailure, requesterOf, type JobCounts, type JobSliceResult, type ReindexProjectPayload } from '@/lib/jobs-queue/types'
import { getAccessibleDocument } from './access'
import { internalRead } from './document-reader'
import { declareDocuments } from '@/lib/files/declaration'

export interface ReindexProjectResult {
  projectId: string
  jobId: string
}

export const REINDEX_SLICE_DOCUMENTS = 200

export const REINDEX_CONCURRENCY = 4

export async function forEachBounded<T>(
  items: readonly T[],
  concurrency: number,
  work: (item: T) => Promise<void>
): Promise<void> {
  let next = 0
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) await work(items[next++])
  })
  await Promise.all(workers)
}

export async function reindexProject(
  session: AuthorizedSession,
  projectId: string
): Promise<ReindexProjectResult> {
  await requireProjectAccess(session, projectId, ['project:documents:write', 'project:edit'])

  const open = await findOpenJobId({
    kind: 'reindex_project',
    organizationId: session.organizationId,
    matching: { projectId },
  })
  if (open) return { projectId, jobId: open }

  const payload: ReindexProjectPayload = {
    projectId,
    requester: requesterOf(session),
    cursor: null,
    counts: emptyCounts(),
  }
  const { jobId } = await enqueueJob({
    kind: 'reindex_project',
    organizationId: session.organizationId,
    payload,
  })
  return { projectId, jobId }
}

async function readAgainAllowed(session: AuthorizedSession, row: DocumentListRow): Promise<boolean> {
  const doc = await getAccessibleDocument(session, row.id, 'write')
  if (doc.authoredBy !== 'user' && doc.publishedVersionId === null) return false
  return !IN_FLIGHT_DOCUMENT_STATUSES.has(doc.status) && doc.status !== 'quarantined'
}

export async function runReindexSlice(
  session: AuthorizedSession,
  payload: ReindexProjectPayload
): Promise<JobSliceResult<ReindexProjectPayload>> {
  try {
    await requireProjectAccess(session, payload.projectId, ['project:documents:write', 'project:edit'])
  } catch (error) {
    if (!(error instanceof NotFoundError) && !(error instanceof ForbiddenError)) throw error
    console.warn(`[reindex] project ${payload.projectId}: the requester no longer has access; stopping`)
    return { done: true, payload }
  }

  const { rows, nextCursor } = await listProjectDocumentPage(payload.projectId, session.organizationId, {
    reader: internalRead('ingest'),
    cursor: payload.cursor ?? undefined,
    limit: REINDEX_SLICE_DOCUMENTS,
  })

  const counts: JobCounts = { ...payload.counts, failedNames: [...payload.counts.failedNames] }
  const allowed: DocumentListRow[] = []
  await forEachBounded(rows, REINDEX_CONCURRENCY, async (row) => {
    try {
      if (await readAgainAllowed(session, row)) allowed.push(row)
      else counts.skipped += 1
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ForbiddenError) counts.skipped += 1
      else recordJobFailure(counts, documentDisplayName(row))
    }
  })
  if (allowed.length > 0) await declareAll(session.organizationId, allowed, counts)

  const next = { ...payload, cursor: nextCursor, counts }
  if (!nextCursor) logReindexSummary(next)
  return { done: !nextCursor, payload: next }
}

async function declareAll(organizationId: string, rows: readonly DocumentListRow[], counts: JobCounts): Promise<void> {
  try {
    const declared = new Set((await declareDocuments(organizationId, rows.map((row) => row.id), { readAgain: true, priority: 'bulk' })).map((document) => document.id))
    for (const row of rows) counts[declared.has(row.id) ? 'queued' : 'skipped'] += 1
  } catch {
    for (const row of rows) recordJobFailure(counts, documentDisplayName(row))
  }
}

function logReindexSummary(payload: ReindexProjectPayload): void {
  const { queued, skipped, failed, failedNames } = payload.counts
  const line =
    `[reindex] project ${payload.projectId}: ${queued} re-dispatched, ${skipped} skipped, ${failed} failed` +
    (failed > 0 ? ` (${failedNames.join(', ')}${failed > failedNames.length ? ', …' : ''})` : '')
  if (failed > 0) console.warn(line)
  else console.debug(line)
}
