import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { designSystemDraftPreviewSchema } from '@/lib/document-design/design-system-wire'
import { previewDraftDesignSystem } from '@/lib/document-design/preview'

export const POST = apiRoute(
  async ({ session, request }) => previewDraftDesignSystem(session, await parseJsonBody(request, designSystemDraftPreviewSchema)),
  {
    authz: {
      enforcedBy:
        'draftDesignSystem (org member; saves no system; `from` a project’s own system authorizes project:view on it; each ' +
        '`fromDocuments` document -> storedDocument -> getAccessibleDocument, as its download)',
    },
  },
)
