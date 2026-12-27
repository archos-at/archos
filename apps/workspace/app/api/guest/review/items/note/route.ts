import { guestApiRoute } from '@/lib/api/guest-route'
import { parseJsonBody } from '@/lib/api/handler'
import { noteChangesRequestSchema } from '@/lib/drawing-reviews/wire'
import { noteAsGuest } from '@/lib/guest-review/guest-service'

export const POST = guestApiRoute(
  async ({ guest, request }) => noteAsGuest(guest, await parseJsonBody(request, noteChangesRequestSchema)),
  { authz: { enforcedBy: 'noteAsGuest -> guestSight: only changes on their one document' } }
)
