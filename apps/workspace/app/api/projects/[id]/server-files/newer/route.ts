import { apiRoute } from '@/lib/api/handler'
import { newerOnServer } from '@/lib/file-server/service'
import { FILE_SERVER_CALL_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string }>(async ({ session, params, request }) => ({ documents: await newerOnServer(session, params.id, request.signal) }), {
  authz: { enforcedBy: 'newerOnServer (file-server flag + requireProjectAccess project:view for the server; findProjectDocumentsByIds for the documents)' },
  limits: { rule: FILE_SERVER_CALL_LIMIT },
})
