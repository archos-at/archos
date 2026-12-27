import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { designSystemPreviewSchema } from '@/lib/document-design/design-system-wire'
import { previewDesignSystem } from '@/lib/document-design/preview'

export const POST = apiRoute<{ id: string }>(
  async ({ session, request, params }) => previewDesignSystem(session, params.id, await parseJsonBody(request, designSystemPreviewSchema)),
  {
    authz: {
      enforcedBy:
        'readableDesignSystem (org member, as design-system-get: the brand default is every office’s, a project’s own needs project:view on it); saves nothing',
    },
  },
)
