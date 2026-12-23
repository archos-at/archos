import { apiRoute } from '@/lib/api/handler'
import { takeBackProposal } from '@/lib/proposals/standing-yes'

type Params = { id: string }

export const POST = apiRoute<Params>(async ({ session, params }) => ({ proposal: await takeBackProposal(session, params.id) }), {
  authz: {
    enforcedBy:
      'takeBackProposal (read gate + the right to decide this proposal, only for the person it ran for; then the checks of the operation that takes it back)',
  },
})
