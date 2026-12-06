import { guestApiRoute } from '@/lib/api/guest-route'
import { parseJsonBody } from '@/lib/api/handler'
import { updateAnnotationRequestSchema } from '@/lib/annotations/types'
import { readGuestItem, updateGuestItem } from '@/lib/guest-review/guest-service'

type Params = { annotationId: string }

export const GET = guestApiRoute<Params>(async ({ guest, params }) => readGuestItem(guest, params.annotationId), {
  authz: { enforcedBy: 'readGuestItem -> guestSight: an item they may not see answers 404' },
})

export const PATCH = guestApiRoute<Params>(
  async ({ guest, request, params }) =>
    updateGuestItem(guest, params.annotationId, await parseJsonBody(request, updateAnnotationRequestSchema)),
  { authz: { enforcedBy: 'updateGuestItem: done on what waits on them, send back or confirm what they raised; nothing else' } }
)
