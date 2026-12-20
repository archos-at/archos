import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { resolveDocumentMoveRun } from '@/lib/projects/document-move-runs/service'
import { documentMoveRunParamsSchema, resolveDocumentMoveRunSchema } from '@/lib/projects/document-move-runs/types'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const parsed = documentMoveRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return resolveDocumentMoveRun(session, parsed.data.runId, await parseJsonBody(request, resolveDocumentMoveRunSchema))
  },
  {
    status: 202,
    authz: { enforcedBy: 'resolveDocumentMoveRun (the requester only; each answered document in the job through moveDocumentToFolder)' },
  }
)
