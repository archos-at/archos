import { NextResponse } from 'next/server'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { getAnswerFeedbackDigest } from '@/lib/feedback/service'
import { requireFeedbackQuery } from '@/lib/feedback/query'

export const GET = platformApiRoute(
  async ({ request, session }) => {
    const params = new URL(request.url).searchParams
    const result = await getAnswerFeedbackDigest(session, requireFeedbackQuery(params), {
      locale: params.get('locale') ?? 'de',
      refresh: params.get('refresh') === '1',
    })

    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  },
  { permission: PLATFORM_PERMISSIONS.organizationsView }
)
