import 'server-only'
import { isApiError } from '@/lib/api/errors'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import { unaskedSpendAllowed } from '@/lib/budgets/unasked-spend'
import type { SitePhotoCheckPayload } from '@/lib/jobs-queue/types'
import { checkSitePhoto } from './site-photo'

const settles = (error: unknown): boolean =>
  isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429

export async function runSitePhotoCheckJob(organizationId: string, payload: SitePhotoCheckPayload): Promise<void> {
  const session = await resolvePinnedRequesterSessionStrict({ ...payload.uploader, organizationId })
  if (!session) return
  if (!(await unaskedSpendAllowed(session, payload.projectId))) {
    console.debug(`[site photo check] the budget is spent; ${payload.photoId} is not checked`)
    return
  }
  try {
    await checkSitePhoto(session, payload.photoId, { by: 'upload' })
  } catch (error) {
    if (!settles(error)) throw error
    console.debug(`[site photo check] ${payload.photoId} is not checked:`, isApiError(error) ? error.code : error)
  }
}
