import { apiRoute } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { returnDocumentMoveRun } from '@/lib/projects/document-move-runs/service'
import { documentMoveRunParamsSchema } from '@/lib/projects/document-move-runs/types'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params }) => {
    const parsed = documentMoveRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return returnDocumentMoveRun(session, parsed.data.runId)
  },
  {
    status: 202,
    authz: { enforcedBy: 'returnDocumentMoveRun (the requester only; each item in the job through the single document and folder moves)' },
  }
)
