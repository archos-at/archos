import { apiRoute, parseQuery } from '@/lib/api/handler'
import { forgetRun, getKeepRun } from '@/lib/file-server/keep-runs/service'
import { keepRunQuery } from '@/lib/file-server/keep-runs/types'

type Params = { id: string; runId: string }

export const GET = apiRoute<Params>(async ({ session, params, request }) => getKeepRun(session, params.id, params.runId, parseQuery(request, keepRunQuery).after), {
  authz: { enforcedBy: 'getKeepRun (project:view, the requester only)' },
})

export const DELETE = apiRoute<Params>(async ({ session, params }) => forgetRun(session, params.id, params.runId), {
  authz: { enforcedBy: 'forgetRun (project:view, the requester only)' },
})
