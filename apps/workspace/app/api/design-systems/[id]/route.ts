import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { designSystemGetQuerySchema, designSystemUpdateSchema } from '@/lib/document-design/design-system-wire'
import { deleteDesignSystem, updateDesignSystemById } from '@/lib/document-design/manage'
import { designSystemFile, getDesignSystem } from '@/lib/document-design/service'

const MANAGED =
  'the office’s system: authorize org:design-systems:manage; a project’s own: authorize project:view and project:manage on it'

export const GET = apiRoute<{ id: string }>(
  async ({ session, request, params }) => {
    const { path, documentId } = parseQuery(request, designSystemGetQuerySchema)
    return path === undefined ? getDesignSystem(session, params.id) : designSystemFile(session, params.id, path, documentId)
  },
  {
    authz: {
      enforcedBy:
        'findDesignSystem (org member; the brand default is every office’s, any other system only its own organization’s, a project’s own only with project:view on it; a face is served only where the manifest marks it embed; with a documentId also storedDocument -> getAccessibleDocument)',
    },
  },
)

export const PATCH = apiRoute<{ id: string }>(
  async ({ session, request, params }) =>
    updateDesignSystemById(session, params.id, await parseJsonBody(request, designSystemUpdateSchema)),
  { authz: { enforcedBy: `updateDesignSystemById (${MANAGED})` } },
)

export const DELETE = apiRoute<{ id: string }>(
  async ({ session, params }) => deleteDesignSystem(session, params.id),
  { authz: { enforcedBy: `deleteDesignSystem (${MANAGED})` } },
)
