import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { getAnswerFeedbackHealth } from '@/lib/feedback/service'
import { requireFeedbackQuery } from '@/lib/feedback/query'

export const GET = platformApiRoute(
  async ({ request, session }) => getAnswerFeedbackHealth(session, requireFeedbackQuery(new URL(request.url).searchParams)),
  { permission: PLATFORM_PERMISSIONS.organizationsView }
)
