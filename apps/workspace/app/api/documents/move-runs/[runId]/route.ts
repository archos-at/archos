import { apiRoute } from '@/lib/api/handler'
import { getDocumentMoveRun } from '@/lib/projects/document-move-runs/service'

type Params = { runId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => getDocumentMoveRun(session, params.runId),
  { authz: { enforcedBy: 'getDocumentMoveRun (the requester only)' } }
)
