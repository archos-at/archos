import { z } from 'zod'
import { NotFoundError } from '@/lib/api/errors'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { getProductFeedbackScreenshotForPlatform, parseScreenshotIndex } from '@/lib/product-feedback/service'

type Params = { reportId?: string | string[]; index?: string | string[] }

function parseReportId(params: Params): string {
  const parsed = z.guid().safeParse(params.reportId)
  if (!parsed.success) throw new NotFoundError('Unknown feedback report.')
  return parsed.data
}

export const GET = platformApiRoute<Params>(
  async ({ session, params }) =>
    getProductFeedbackScreenshotForPlatform(session, parseReportId(params), parseScreenshotIndex(params.index)),
  { permission: PLATFORM_PERMISSIONS.settingsView }
)
