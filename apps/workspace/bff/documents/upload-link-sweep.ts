import 'server-only'
import { files } from '@/lib/files/client'
import { deleteUploadLink, listUploadLinksExpiredBefore } from './upload-link-stagings'

export const UPLOAD_LINK_SWEEP_MARGIN_MS = 60 * 60_000
export const UPLOAD_LINK_SWEEP_BATCH = 200

export interface UploadLinkSweepResult {
  forgotten: number
  deleted: number
  failed: number
}

export async function sweepExpiredUploadLinks(now: Date = new Date()): Promise<UploadLinkSweepResult> {
  const expired = await listUploadLinksExpiredBefore(new Date(now.getTime() - UPLOAD_LINK_SWEEP_MARGIN_MS), UPLOAD_LINK_SWEEP_BATCH)
  const result: UploadLinkSweepResult = { forgotten: 0, deleted: 0, failed: 0 }
  for (const link of expired) {
    try {
      await files.forgetFile(link.organizationId, link.fileId)
      if (link.stagedAt && !link.filedAt) result.forgotten += 1
      await deleteUploadLink(link.organizationId, link.fileId)
      result.deleted += 1
    } catch (error) {
      result.failed += 1
      console.warn(`[upload-links] sweep could not forget staged file ${link.fileId}; the next sweep tries again:`, error)
    }
  }
  return result
}
