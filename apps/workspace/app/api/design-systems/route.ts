import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { designSystemCreateSchema, designSystemListQuerySchema } from '@/lib/document-design/design-system-wire'
import { createDesignSystem, listDesignSystems } from '@/lib/document-design/manage'

export const GET = apiRoute(async ({ session, request }) => listDesignSystems(session, parseQuery(request, designSystemListQuerySchema)), {
  authz: {
    enforcedBy:
      'listDesignSystems (org member reads the office’s systems; a project’s own only where can project:view on it)',
  },
})

export const POST = apiRoute(
  async ({ session, request }) => createDesignSystem(session, await parseJsonBody(request, designSystemCreateSchema)),
  {
    status: 201,
    authz: {
      enforcedBy:
        'createDesignSystem (the office’s: authorize org:design-systems:manage; a project’s: authorize project:manage on it)',
    },
  },
)
