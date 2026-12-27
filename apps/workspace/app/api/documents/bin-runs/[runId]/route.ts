import { apiRoute } from '@/lib/api/handler'
import { getDocumentBinRun } from '@/lib/projects/document-bin-runs/service'

type Params = { runId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => getDocumentBinRun(session, params.runId),
  { authz: { enforcedBy: 'getDocumentBinRun (the requester only)' } }
)
