import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { projectDesignSystemSetSchema } from '@/lib/document-design/design-system-wire'
import { setProjectDesignSystem } from '@/lib/document-design/manage'

export const PUT = apiRoute<{ id: string }>(
  async ({ session, request, params }) =>
    setProjectDesignSystem(session, params.id, await parseJsonBody(request, projectDesignSystemSetSchema)),
  {
    authz: {
      enforcedBy:
        'setProjectDesignSystem (authorize project:manage on the project; the system it copies is read as design-system-get reads it)',
    },
  },
)
