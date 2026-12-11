import 'server-only'
import type { JobAttempt, RevisionTell, RevisionToldPayload } from '@/lib/jobs-queue/types'
import { SCREENED_ONLY } from './document-reader'
import { findDocumentInOrg } from './repository'
import { writeRevisionItems } from './revision-notify'
import type { RevisionFound } from '@/lib/drawing-reviews/changes-queue'

/** One `document.new_revision` row per recipient, with what the comparison found, or saying it has not compared yet. */
export async function tellNewRevision(
  organizationId: string,
  newerId: string,
  olderId: string,
  tell: RevisionTell,
  found: RevisionFound | null
): Promise<number> {
  const sameDocument = newerId === olderId
  const [newer, older] = await Promise.all([
    findDocumentInOrg(newerId, organizationId, SCREENED_ONLY),
    sameDocument ? null : findDocumentInOrg(olderId, organizationId, SCREENED_ONLY),
  ])
  const follow = sameDocument ? newer : older
  if (!newer || !follow || newer.lifecycle !== 'active') return 0
  const announcement = {
    organizationId,
    actorUserId: tell.actorUserId,
    newerId,
    olderId,
    versionId: tell.versionId,
    previousUploaderIds: tell.previousUploaderIds,
    changeSummary: tell.changeSummary,
    audience: tell.audience,
  }
  return writeRevisionItems(announcement, newer, follow, tell.anchorId, found)
}

export async function runRevisionTold(organizationId: string, payload: RevisionToldPayload, _attempt: JobAttempt): Promise<void> {
  await tellNewRevision(organizationId, payload.newerId, payload.olderId, payload.tell, null)
}
