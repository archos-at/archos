import { apiRoute, parseQuery } from '@/lib/api/handler'
import { keepPlanFor } from '@/lib/file-server/keep-runs/service'
import { keepPlanQuery } from '@/lib/file-server/keep-runs/types'
import { FILE_SERVER_CALL_LIMIT } from '@/lib/limits/catalog'

export const GET = apiRoute<{ id: string }>(async ({ session, params, request }) => keepPlanFor(session, params.id, parseQuery(request, keepPlanQuery).folder, request.signal), {
  authz: { enforcedBy: 'keepPlanFor (browseServer: file-server flag + project:view for the server)' },
  limits: { rule: FILE_SERVER_CALL_LIMIT },
})
