import { apiRoute } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { getDocumentBinRun } from '@/lib/projects/document-bin-runs/service'
import { documentBinRunParamsSchema } from '@/lib/projects/document-bin-runs/types'

type Params = { runId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    const parsed = documentBinRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return getDocumentBinRun(session, parsed.data.runId)
  },
  { authz: { enforcedBy: 'getDocumentBinRun (the requester only)' } }
)
