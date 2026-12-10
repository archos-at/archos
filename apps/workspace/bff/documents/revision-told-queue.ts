import 'server-only'
import { v5 as uuidv5 } from 'uuid'
import type { insertJobIfAbsent } from '@/lib/jobs-queue/repository'
import { BFF_JOB_PRIORITY, type RevisionTell } from '@/lib/jobs-queue/types'
import type { NewRevisionAnnouncement } from './revision-notify'

export const TOLD_WITHOUT_NUMBERS_AFTER_MS = 10 * 60_000

const SUMMARY_KEPT = 8000
const UPLOADERS_KEPT = 20

export interface RevisionFound {
  changes: number
  guarded: number
}

export type RevisionToldJob = Parameters<typeof insertJobIfAbsent>[0]

export function tellOf(announcement: NewRevisionAnnouncement, anchorId: string): RevisionTell {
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
