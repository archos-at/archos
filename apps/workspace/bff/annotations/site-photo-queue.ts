import 'server-only'
import { v5 as uuidv5 } from 'uuid'
import { restrictedCollectionBase } from '@/lib/authz/folder-access-rule'
import type { Document } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { insertJobIfAbsent } from '@/lib/jobs-queue/repository'
import { BFF_JOB_PRIORITY, type SitePhotoCheckPayload } from '@/lib/jobs-queue/types'
import { isSitePhoto } from './site-photo-subject'

export const sitePhotoCheckJobId = (photoId: string): string => uuidv5(`grid:site-photo-check:${photoId}`, uuidv5.URL)

type UploadedPhoto = Pick<
  Document,
  'id' | 'scope' | 'projectId' | 'lifecycle' | 'contentType' | 'filename' | 'collectionName' | 'createdBy'
>

export function checksOnUpload(document: UploadedPhoto): document is UploadedPhoto & { projectId: string } {
  return (
    document.scope === 'project' &&
    Boolean(document.projectId) &&
    document.lifecycle === 'active' &&
    isSitePhoto(document) &&
    restrictedCollectionBase(document.collectionName.toLowerCase()) === null
  )
}

export async function queueSitePhotoCheck(
  organizationId: string,
  document: UploadedPhoto,
  uploaderEmail: string | null = null
): Promise<boolean> {
  if (!checksOnUpload(document)) return false
  try {
    return await withTenant({ organizationId }, () =>
      insertJobIfAbsent({
        kind: 'site_photo_check',
        organizationId,
        priority: BFF_JOB_PRIORITY.bulk,
        jobId: sitePhotoCheckJobId(document.id),
        payload: {
          photoId: document.id,
          projectId: document.projectId,
          uploader: { userId: document.createdBy, email: uploaderEmail },
        } satisfies SitePhotoCheckPayload,
      })
    )
  } catch (error) {
    console.warn(`[site photo check] could not queue the check of ${document.id}:`, error)
    return false
  }
}
