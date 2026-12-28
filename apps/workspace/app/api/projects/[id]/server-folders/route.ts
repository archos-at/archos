import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { linkFolder, unlinkFolder } from '@/lib/file-server/connection-service'
import { linkedFolders } from '@/lib/file-server/service'
import { linkRequestSchema } from '@/lib/file-server/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => ({ folders: await linkedFolders(session, params.id) }), {
  authz: { enforcedBy: 'linkedFolders (file-server flag + requireProjectAccess project:view)' },
})

export const PUT = apiRoute<Params>(async ({ session, params, request }) => ({ folders: await linkFolder(session, params.id, await parseJsonBody(request, linkRequestSchema), request) }), {
  authz: { enforcedBy: 'linkFolder (file-server flag + office administrator + requireProjectAccess project:view)' },
})

export const DELETE = apiRoute<Params>(async ({ session, params, request }) => ({ folders: await unlinkFolder(session, params.id, await parseJsonBody(request, linkRequestSchema), request) }), {
  authz: { enforcedBy: 'unlinkFolder (file-server flag + office administrator + requireProjectAccess project:view)' },
})
