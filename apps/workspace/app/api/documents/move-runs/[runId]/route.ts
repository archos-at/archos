import { apiRoute } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { getDocumentMoveRun } from '@/lib/projects/document-move-runs/service'
import { documentMoveRunParamsSchema } from '@/lib/projects/document-move-runs/types'

type Params = { runId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    const parsed = documentMoveRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return getDocumentMoveRun(session, parsed.data.runId)
  },
  { authz: { enforcedBy: 'getDocumentMoveRun (the requester only)' } }
)
