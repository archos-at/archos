import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { asProblem } from '@/lib/base-knowledge/http/problem'
import { requireOfficeStandardsEnabled } from '@/lib/base-knowledge/office/access'
import { recordBaseKnowledgeCheck } from '@/lib/base-knowledge/office/service'
import { recordCheckBodySchema } from '@/lib/base-knowledge/wire'

type Params = { entryId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) =>
    asProblem(async () => {
      requireOfficeStandardsEnabled(session)
      const body = await parseJsonBody(request, recordCheckBodySchema)
      return recordBaseKnowledgeCheck(session, params.entryId, body)
    }),
  { authz: { enforcedBy: 'recordBaseKnowledgeCheck (canManageOfficeShelf)' }, status: 201 }
)
