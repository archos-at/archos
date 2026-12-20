import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { forkDraftVersion, listDocumentVersionViews, toDocumentVersionView } from '@/lib/documents/lifecycle'
import { forkDraftRequestSchema } from '@/lib/documents/lifecycle-types'
import { draftBirthOf, draftWriter } from '@/lib/documents/draft-writer'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => listDocumentVersionViews(session, params.id),
  { authz: { enforcedBy: 'listDocumentVersionViews -> getAccessibleDocument (project:view | org membership | conversation viewer)' } }
)

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    await parseJsonBody(request, forkDraftRequestSchema)
    const version = await forkDraftVersion(session, params.id, request, draftBirthOf(await draftWriter()))
    return { version: await toDocumentVersionView(session.organizationId, version) }
  },
  {
    authz: {
      enforcedBy:
        'forkDraftVersion -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit, AND project:documents:generate); the in-product agent forks only in a chat, under its filing confinement, and its draft is stamped as made by it in that chat; an outside agent’s draft is stamped agent with no chat',
    },
    status: 201,
  }
)
