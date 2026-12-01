import { z } from 'zod'
import { NotFoundError } from '@/lib/api/errors'
import { apiRoute } from '@/lib/api/handler'
import { getOwnProductFeedbackScreenshot, parseScreenshotIndex } from '@/lib/product-feedback/service'

type Params = { reportId?: string | string[]; index?: string | string[] }

function parseReportId(params: Params): string {
  const parsed = z.guid().safeParse(params.reportId)
  if (!parsed.success) throw new NotFoundError('Unknown feedback report.')
  return parsed.data
}

export const GET = apiRoute<Params>(
  async ({ session, params }) =>
    getOwnProductFeedbackScreenshot(session, parseReportId(params), parseScreenshotIndex(params.index)),
  {
    authz: {
      enforcedBy: 'getOwnProductFeedbackScreenshot (the reporter, or org:settings:manage for the office; rows keyed to the session)',
    },
  }
)
