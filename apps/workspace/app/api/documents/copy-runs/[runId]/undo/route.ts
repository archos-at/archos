import { apiRoute } from '@/lib/api/handler'
import { removeDocumentCopyRun } from '@/lib/projects/document-copy-runs/service'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params }) => removeDocumentCopyRun(session, params.runId),
  {
    status: 202,
    authz: { enforcedBy: 'removeDocumentCopyRun (the requester only; each copy in the job through deleteDocument)' },
  }
)
