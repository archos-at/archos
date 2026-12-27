import { guestApiRoute } from '@/lib/api/guest-route'
import { parseJsonBody } from '@/lib/api/handler'
import { createAnnotationRequestSchema } from '@/lib/annotations/types'
import { listGuestItems, raiseGuestItem } from '@/lib/guest-review/guest-service'

export const GET = guestApiRoute(async ({ guest }) => listGuestItems(guest), {
  authz: { enforcedBy: 'listGuestItems -> guestSight: shared with them, raised by them or waiting on them; a hidden item’s change only' },
})

export const POST = guestApiRoute(
  async ({ guest, request }) => raiseGuestItem(guest, await parseJsonBody(request, createAnnotationRequestSchema)),
  { authz: { enforcedBy: 'raiseGuestItem: a correction, question or note of their own, shared with them, to the office' }, status: 201 }
)
