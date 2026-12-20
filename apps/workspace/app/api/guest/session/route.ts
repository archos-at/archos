import { guestApiRoute } from '@/lib/api/guest-route'
import { guestSession } from '@/lib/guest-review/guest-service'

export const GET = guestApiRoute(async ({ guest }) => guestSession(guest), {
  authz: { enforcedBy: 'guestApiRoute -> requireGuest: the signed cookie names a link that is still usable' },
})
