import { getLocale } from '@/i18n/server'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { applyProposals } from '@/lib/proposals/apply-many'
import { applyManyRequestSchema } from '@/lib/proposals/apply-many-wire'

export const POST = apiRoute(
  async ({ session, request }) =>
    applyProposals(session, await parseJsonBody(request, applyManyRequestSchema), request, await getLocale()),
  {
    authz: {
      enforcedBy:
        'applyProposals walks at most 50 proposals through applyProposal, each with its own read gate, requireProjectAccess with the kind’s right and the applier’s checks; a refused one answers its error and the rest go on',
    },
  }
)
