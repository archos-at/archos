import { getLocale } from '@/i18n/server'
import { apiRoute, parseOptionalJsonBody } from '@/lib/api/handler'
import { applyProposal } from '@/lib/proposals/service'
import { applyProposalBodySchema } from '@/lib/proposals/types'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const body = await parseOptionalJsonBody(request, applyProposalBodySchema)
    return { proposal: await applyProposal(session, params.id, request, { ...body, locale: await getLocale() }) }
  },
  {
    authz: {
      enforcedBy:
        'applyProposal (read gate + requireProjectAccess with the kind’s right: project:documents:write for a file operation, project:memory:write for a note or a profile change, project:edit for all; then the applier’s own checks)',
    },
  }
)
