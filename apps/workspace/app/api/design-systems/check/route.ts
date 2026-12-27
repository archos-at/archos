import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { designSystemCheckSchema } from '@/lib/document-design/design-system-wire'
import { checkDesignSystem } from '@/lib/document-design/manage'

export const POST = apiRoute(
  async ({ session, request }) => checkDesignSystem(session, await parseJsonBody(request, designSystemCheckSchema)),
  {
    authz: {
      enforcedBy:
        'checkDesignSystem (org member; saves nothing; `from` a project’s own system authorizes project:view on it)',
    },
  },
)
