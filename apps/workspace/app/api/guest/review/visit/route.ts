import { guestApiRoute } from '@/lib/api/guest-route'
import { visitAsGuest } from '@/lib/guest-review/guest-service'

export const POST = guestApiRoute(async ({ guest }) => visitAsGuest(guest), {
  authz: { enforcedBy: 'visitAsGuest: records the guest’s own visit to their one document' },
})
