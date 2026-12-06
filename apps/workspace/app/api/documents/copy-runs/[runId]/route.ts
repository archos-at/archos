import { apiRoute } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { getDocumentCopyRun } from '@/lib/projects/document-copy-runs/service'
import { documentCopyRunParamsSchema } from '@/lib/projects/document-copy-runs/types'

type Params = { runId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    const parsed = documentCopyRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return getDocumentCopyRun(session, parsed.data.runId)
  },
  { authz: { enforcedBy: 'getDocumentCopyRun (the requester only)' } }
)
