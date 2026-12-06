import { guestApiRoute } from '@/lib/api/guest-route'
import { parseJsonBody } from '@/lib/api/handler'
import { createReplyRequestSchema } from '@/lib/annotations/types'
import { replyAsGuest } from '@/lib/guest-review/guest-service'

type Params = { annotationId: string }

export const POST = guestApiRoute<Params>(
  async ({ guest, request, params }) => replyAsGuest(guest, params.annotationId, await parseJsonBody(request, createReplyRequestSchema)),
  { authz: { enforcedBy: 'replyAsGuest -> guestSight: only on an item shared with them' }, status: 201 }
)
