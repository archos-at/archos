import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { editPageRequestSchema, savePageRequestSchema } from '@/lib/pages/page-wire'
import { editPage, readPage, savePage } from '@/lib/pages/service'

type Params = { id: string }

const WRITES =
  'requirePageToWrite -> getAccessibleDocument write + requireTransitionPermission (project:documents:write | project:edit, AND project:documents:generate)'

export const GET = apiRoute<Params>(async ({ session, params }) => ({ page: await readPage(session, params.id) }), {
  authz: { enforcedBy: 'readPage -> getAccessibleDocument (project:view | org membership | own shelf); each linked page only if the reader may open it' },
})

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => ({ saved: await savePage(session, params.id, await parseJsonBody(request, savePageRequestSchema), request) }),
  { authz: { enforcedBy: WRITES } }
)

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => ({ saved: await editPage(session, params.id, await parseJsonBody(request, editPageRequestSchema), request) }),
  { authz: { enforcedBy: `${WRITES}; what an agent writes is an edit of its own that a person keeps or undoes` } }
)
