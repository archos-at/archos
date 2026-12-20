import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { resolveDocumentCopyRun } from '@/lib/projects/document-copy-runs/service'
import { documentCopyRunParamsSchema, resolveDocumentCopyRunSchema } from '@/lib/projects/document-copy-runs/types'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const parsed = documentCopyRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return resolveDocumentCopyRun(session, parsed.data.runId, await parseJsonBody(request, resolveDocumentCopyRunSchema))
  },
  {
    status: 202,
    authz: { enforcedBy: 'resolveDocumentCopyRun (the requester only; each answered file in the job through the shelf upload)' },
  }
)
