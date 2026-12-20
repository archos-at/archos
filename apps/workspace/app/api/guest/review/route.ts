import { guestApiRoute } from '@/lib/api/guest-route'
import { readGuestRound } from '@/lib/guest-review/guest-service'

export const GET = guestApiRoute(async ({ guest }) => readGuestRound(guest), {
  authz: { enforcedBy: 'readGuestRound -> guestRoundView: the guest and whoever raised or holds what they may see' },
})
