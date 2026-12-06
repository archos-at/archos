import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import type { Document } from '@/lib/db/schema/documents'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { listMarkSitePhotos, marksWithSitePhotos, type PlanVisibility } from './site-photo-repository'
import type { MarkSitePhotoView } from './site-photo-verdicts'

export async function visibility(session: AuthorizedSession, projectId: string): Promise<PlanVisibility> {
  const [reader, hiddenFolderIds] = await Promise.all([
    shelfReaderFor(session, { scope: 'project', projectId }),
    getHiddenFolderIds(session, projectId),
  ])
  return { reader, hiddenFolderIds }
}

export async function sitePhotosOfMarks(
  session: AuthorizedSession,
  doc: Pick<Document, 'projectId' | 'scope'>,
  annotationIds: readonly string[]
): Promise<ReadonlyMap<string, MarkSitePhotoView[]>> {
  const out = new Map<string, MarkSitePhotoView[]>()
  if (!doc.projectId || !(await marksWithSitePhotos(session.organizationId, annotationIds))) return out
  const seen = await visibility(session, doc.projectId)
  for (const row of await listMarkSitePhotos(session.organizationId, annotationIds, seen)) {
    const views = out.get(row.annotationId) ?? []
    views.push({
      documentId: row.photoDocumentId,
      name: row.name,
      verdict: row.verdict,
      checkedAt: row.checkedAt.toISOString(),
      takenAt: row.takenAt.toISOString(),
      dismissed: row.dismissed,
    })
    out.set(row.annotationId, views)
  }
  return out
}
