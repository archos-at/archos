import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { continueKeepRun } from '@/lib/file-server/keep-runs/service'
import { continueKeepRunSchema } from '@/lib/file-server/keep-runs/types'

export const POST = apiRoute<{ id: string; runId: string }>(async ({ session, params, request }) => continueKeepRun(session, params.id, params.runId, await parseJsonBody(request, continueKeepRunSchema)), {
  status: 202,
  authz: { enforcedBy: 'continueKeepRun (project:view, the requester only; every right to copy again in the job)' },
})
