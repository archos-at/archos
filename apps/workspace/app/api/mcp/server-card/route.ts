import { publicApiRoute } from '@/lib/api/handler'
import { serverCardResponse } from '@/lib/agent-api/server-card'

export const GET = publicApiRoute(async ({ request }) => serverCardResponse(request), {
  why: 'A client reads the card to find the door before anyone has signed in; it names no office and no person.',
})
