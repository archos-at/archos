import { apiRoute } from '@/lib/api/handler'
import { getDocumentCopyRun } from '@/lib/projects/document-copy-runs/service'

type Params = { runId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => getDocumentCopyRun(session, params.runId),
  { authz: { enforcedBy: 'getDocumentCopyRun (the requester only)' } }
)
