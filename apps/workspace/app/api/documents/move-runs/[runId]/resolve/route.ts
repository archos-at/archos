import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { resolveDocumentMoveRun } from '@/lib/projects/document-move-runs/service'
import { resolveDocumentMoveRunSchema } from '@/lib/projects/document-move-runs/types'

type Params = { runId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) =>
    resolveDocumentMoveRun(session, params.runId, await parseJsonBody(request, resolveDocumentMoveRunSchema)),
  {
    status: 202,
    authz: { enforcedBy: 'resolveDocumentMoveRun (the requester only; each answered document in the job through moveDocumentToFolder)' },
  }
)
