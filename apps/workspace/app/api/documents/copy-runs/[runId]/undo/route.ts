import { apiRoute } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { removeDocumentCopyRun } from '@/lib/projects/document-copy-runs/service'
import { documentCopyRunParamsSchema } from '@/lib/projects/document-copy-runs/types'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params }) => {
    const parsed = documentCopyRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return removeDocumentCopyRun(session, parsed.data.runId)
  },
  {
    status: 202,
    authz: { enforcedBy: 'removeDocumentCopyRun (the requester only; each copy in the job through deleteDocument)' },
  }
)
