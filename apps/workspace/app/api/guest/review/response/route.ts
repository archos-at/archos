import { guestApiRoute } from '@/lib/api/guest-route'
import { parseJsonBody } from '@/lib/api/handler'
import { respondAsGuest } from '@/lib/guest-review/guest-service'
import { reviewResponseRequestSchema } from '@/lib/drawing-reviews/wire'

export const POST = guestApiRoute(
  async ({ guest, request }) => respondAsGuest(guest, await parseJsonBody(request, reviewResponseRequestSchema)),
  { authz: { enforcedBy: 'respondAsGuest -> recordResponse: only the guest’s own row, and only when the round has them responding' } }
)
