import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { resolveDocumentCopyRun } from '@/lib/projects/document-copy-runs/service'
import { resolveDocumentCopyRunSchema } from '@/lib/projects/document-copy-runs/types'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) =>
    resolveDocumentCopyRun(session, params.runId, await parseJsonBody(request, resolveDocumentCopyRunSchema)),
  {
    status: 202,
    authz: { enforcedBy: 'resolveDocumentCopyRun (the requester only; each answered file in the job through the shelf upload)' },
  }
)
