import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { listKeepRuns, startKeepRun } from '@/lib/file-server/keep-runs/service'
import { startKeepRunSchema } from '@/lib/file-server/keep-runs/types'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => listKeepRuns(session, params.id), {
  authz: { enforcedBy: 'listKeepRuns (project:view, only the requester’s own runs)' },
})

export const POST = apiRoute<Params>(async ({ session, params, request }) => startKeepRun(session, params.id, await parseJsonBody(request, startKeepRunSchema)), {
  status: 202,
  authz: { enforcedBy: 'startKeepRun (file-server flag + project:view for the server; requireFolderWrite: project:documents:write + write on the folder; both again for every slice, and the link again for every file, in the job)' },
})
