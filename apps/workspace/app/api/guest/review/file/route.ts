import { guestApiRoute } from '@/lib/api/guest-route'
import { guestFile } from '@/lib/guest-review/guest-service'

export const GET = guestApiRoute(async ({ guest }) => guestFile(guest), {
  authz: { enforcedBy: 'guestFile: the PDF of the one document the guest’s link names, screened' },
})
