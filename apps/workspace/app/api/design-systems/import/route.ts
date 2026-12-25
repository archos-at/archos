import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { designSystemImportSchema } from '@/lib/document-design/design-system-wire'
import { importDesignSystem } from '@/lib/document-design/import/service'

export const POST = apiRoute(
  async ({ session, request }) => importDesignSystem(session, await parseJsonBody(request, designSystemImportSchema)),
  {
    authz: {
      enforcedBy:
        'importDesignSystem (org member; saves nothing) -> storedDocument -> getAccessibleDocument for each stored document ' +
        '(project:view and folder permits for project documents), as its download',
    },
  },
)
