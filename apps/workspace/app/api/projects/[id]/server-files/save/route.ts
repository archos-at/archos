import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { saveToServer } from '@/lib/file-server/service'
import { saveRequestSchema } from '@/lib/file-server/wire'

export const POST = apiRoute<{ id: string }>(async ({ session, params, request }) => saveToServer(session, params.id, await parseJsonBody(request, saveRequestSchema), request), {
  status: 201,
  authz: { enforcedBy: 'saveToServer (file-server flag + project:documents:write + read on the document; only where the office allowed it on the server)' },
})
