import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { browseServer, type ServerQuestion } from '@/lib/file-server/service'
import { browseRequestSchema } from '@/lib/file-server/wire'
import { FILE_SERVER_CALL_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => browseServer(session, params.id, (await parseJsonBody(request, browseRequestSchema)) as ServerQuestion, request.signal, undefined, 'person'),
  { authz: { enforcedBy: 'browseServer (file-server flag + requireProjectAccess project:view; only the folders linked to the project)' }, limits: { rule: FILE_SERVER_CALL_LIMIT } }
)
