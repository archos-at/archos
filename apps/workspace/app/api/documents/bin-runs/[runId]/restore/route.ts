import { apiRoute } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { restoreDocumentBinRun } from '@/lib/projects/document-bin-runs/service'
import { documentBinRunParamsSchema } from '@/lib/projects/document-bin-runs/types'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params }) => {
    const parsed = documentBinRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return restoreDocumentBinRun(session, parsed.data.runId)
  },
  {
    status: 202,
    authz: { enforcedBy: 'restoreDocumentBinRun (the requester only; each document in the job through restoreDocumentFromBin)' },
  }
)
