import 'server-only'
import { v5 as uuidv5 } from 'uuid'
import type { DbExecutor } from '@/lib/db/executor'
import type { PickedPoints } from '@/lib/db/schema/revision-comparisons'
import { withTenant } from '@/lib/db/tenant-context'
import { insertJobIfAbsent } from '@/lib/jobs-queue/repository'
import { BFF_JOB_PRIORITY, type RevisionChangesPayload, type RevisionTell } from '@/lib/jobs-queue/types'

export interface RevisionChangesRequest {
  organizationId: string
  actorUserId: string | null
  actorEmail?: string | null
  documentId: string
  versionId: string | null
  olderDocumentId: string
  olderVersionId?: string | null
  tell?: RevisionTell
}

export type RevisionChangesJob = Parameters<typeof insertJobIfAbsent>[0]

export interface PickedPage {
  page: number
  points: PickedPoints
}

/** Once per pair of revisions; again only for points a person picked, once per pick. */
export function revisionChangesJobId(payload: Omit<RevisionChangesPayload, 'actor' | 'pages'>, picked: PickedPage | null = null): string {
  const pair = `${payload.documentId}:${payload.versionId ?? ''}:${payload.olderDocumentId}:${payload.olderVersionId ?? ''}`
  return uuidv5(`grid:revision-changes:${pair}${picked ? `:${picked.page}:${JSON.stringify(picked.points)}` : ''}`, uuidv5.URL)
}

export function planRevisionChanges(request: RevisionChangesRequest, picked: PickedPage | null = null): RevisionChangesJob | null {
  if (!request.actorUserId) return null
  if (request.documentId === request.olderDocumentId && !request.versionId) return null
  const payload: RevisionChangesPayload = {
    documentId: request.documentId,
    versionId: request.versionId,
    olderDocumentId: request.olderDocumentId,
    olderVersionId: request.olderVersionId ?? null,
    actor: { userId: request.actorUserId, email: request.actorEmail ?? null },
    ...(picked ? { pages: [picked.page] } : {}),
    ...(request.tell && !picked ? { tell: request.tell } : {}),
  }
  return {
    kind: 'revision_changes',
    organizationId: request.organizationId,
    priority: BFF_JOB_PRIORITY.bulk,
    jobId: revisionChangesJobId(payload, picked),
    payload,
  }
}

export function insertRevisionChanges(job: RevisionChangesJob, executor: DbExecutor): Promise<boolean> {
  return insertJobIfAbsent(job, executor)
}

export async function queueRevisionChanges(job: RevisionChangesJob): Promise<boolean> {
  return withTenant({ organizationId: job.organizationId }, () => insertJobIfAbsent(job))
}

export const TOLD_WITHOUT_NUMBERS_AFTER_MS = 10 * 60_000

const SUMMARY_KEPT = 8000
const UPLOADERS_KEPT = 20

export interface RevisionFound {
  changes: number
  guarded: number
}

export type RevisionToldJob = Parameters<typeof insertJobIfAbsent>[0]

interface Announced {
  actorUserId: string | null
  versionId?: string | null
  previousUploaderIds?: readonly (string | null | undefined)[]
  changeSummary?: string | null
  audience?: RevisionTell['audience']
}

export function tellOf(announcement: Announced, anchorId: string): RevisionTell {
  const uploaders = (announcement.previousUploaderIds ?? []).filter((id): id is string => Boolean(id))
  return {
    anchorId,
    actorUserId: announcement.actorUserId,
    versionId: announcement.versionId ?? null,
    previousUploaderIds: [...new Set(uploaders)].slice(0, UPLOADERS_KEPT),
    changeSummary: announcement.changeSummary ? announcement.changeSummary.slice(0, SUMMARY_KEPT) : null,
    ...(announcement.audience ? { audience: announcement.audience } : {}),
  }
}

/** The row goes out after the comparison; this job writes it without numbers when the comparison has not told by then. */
export function planRevisionTold(organizationId: string, newerId: string, olderId: string, tell: RevisionTell, now = new Date()): RevisionToldJob {
  return {
    kind: 'revision_told',
    organizationId,
    priority: BFF_JOB_PRIORITY.bulk,
    jobId: uuidv5(`grid:revision-told:${newerId}:${olderId}:${tell.anchorId}`, uuidv5.URL),
    notBefore: new Date(now.getTime() + TOLD_WITHOUT_NUMBERS_AFTER_MS),
    payload: { newerId, olderId, tell },
  }
}

export function comparedFacts(found: RevisionFound | null, marksNamed: boolean): Record<string, string | number> {
  if (!found) return marksNamed ? {} : { variant: 'not_compared' }
  const variant = found.changes === 0 ? 'compared_none' : found.guarded > 0 ? 'compared_guarded' : 'compared'
  return { variant, changes: found.changes, guarded: found.guarded }
}
