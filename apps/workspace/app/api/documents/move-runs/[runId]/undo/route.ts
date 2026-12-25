import { apiRoute } from '@/lib/api/handler'
import { returnDocumentMoveRun } from '@/lib/projects/document-move-runs/service'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params }) => returnDocumentMoveRun(session, params.runId),
  {
    status: 202,
    authz: { enforcedBy: 'returnDocumentMoveRun (the requester only; each item in the job through the single document and folder moves)' },
  }
)
