import { apiRoute } from '@/lib/api/handler'
import { stopKeepRun } from '@/lib/file-server/keep-runs/service'

export const POST = apiRoute<{ id: string; runId: string }>(async ({ session, params }) => stopKeepRun(session, params.id, params.runId), {
  authz: { enforcedBy: 'stopKeepRun (project:view, the requester only)' },
})
