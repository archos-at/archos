import { apiRoute } from '@/lib/api/handler'
import { restoreDocumentBinRun } from '@/lib/projects/document-bin-runs/service'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params }) => restoreDocumentBinRun(session, params.runId),
  {
    status: 202,
    authz: { enforcedBy: 'restoreDocumentBinRun (the requester only; each document in the job through restoreDocumentFromBin)' },
  }
)
