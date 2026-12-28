import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { keepServerFiles } from '@/lib/file-server/service'
import { keepRequestSchema } from '@/lib/file-server/wire'

export const POST = apiRoute<{ id: string }>(async ({ session, params, request }) => keepServerFiles(session, params.id, await parseJsonBody(request, keepRequestSchema), request), {
  authz: { enforcedBy: 'keepServerFiles (file-server flag + project:view for the server; requireFolderWrite: project:documents:write + write on the folder)' },
})
