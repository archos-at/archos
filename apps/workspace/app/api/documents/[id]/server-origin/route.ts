import { apiRoute } from '@/lib/api/handler'
import { originNow } from '@/lib/file-server/server-origin'
import { FILE_SERVER_CALL_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string }>(async ({ session, params, request }) => originNow(session, params.id, request.signal), {
  authz: { enforcedBy: 'originNow (getAccessibleDocument for the document; file-server flag + requireProjectAccess project:view for the server)' },
  limits: { rule: FILE_SERVER_CALL_LIMIT },
})
