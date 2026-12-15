import { apiRoute, parseQuery } from '@/lib/api/handler'
import { designSystemGetQuerySchema } from '@/lib/document-design/design-system-wire'
import { designSystemFile, getDesignSystem } from '@/lib/document-design/service'

export const GET = apiRoute<{ id: string }>(
  async ({ session, request, params }) => {
    const { path } = parseQuery(request, designSystemGetQuerySchema)
    return path === undefined ? getDesignSystem(session, params.id) : designSystemFile(session, params.id, path)
  },
  {
    authz: {
      enforcedBy:
        'findDesignSystem (org member; the brand default is every office’s, any other system only its own organization’s; a face is served only where the manifest marks it embed)',
    },
  },
)
