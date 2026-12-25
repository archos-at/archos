import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { shelfOf } from '@/lib/documents/shelf-scope'
import { createPageRequestSchema } from '@/lib/pages/page-wire'
import { createPage } from '@/lib/pages/service'

export const POST = apiRoute(
  async ({ session, request }) => {
    const { scope, projectId, ...page } = await parseJsonBody(request, createPageRequestSchema)
    return createPage(session, shelfOf({ scope, projectId }, request, session), page, request)
  },
  {
    authz: {
      enforcedBy:
        'createPage -> uploadToShelf (requireShelfWrite: project:documents:write | project:edit, any member on the office shelf outside its norms, the caller’s own shelf; folder write); the in-product agent only from a chat, under its filing confinement, and what it writes is a version of its own, marked as made by it',
    },
    status: 201,
  }
)
