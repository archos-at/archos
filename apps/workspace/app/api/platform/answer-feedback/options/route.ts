import { NextResponse } from 'next/server'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { requireFeedbackQuery } from '@/lib/feedback/query'
import { getAnswerFeedbackFilterOptions } from '@/lib/feedback/export-service'

export const GET = platformApiRoute(
  async ({ request, session }) => {
    const query = requireFeedbackQuery(new URL(request.url).searchParams)
    const options = await getAnswerFeedbackFilterOptions(session, query)
    return NextResponse.json(options, { headers: { 'Cache-Control': 'no-store' } })
  },
  { permission: PLATFORM_PERMISSIONS.organizationsView }
)
