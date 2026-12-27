import { apiRoute } from '@/lib/api/handler'
import { refreshConnectorTools } from '@/lib/connectors/service'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params }) => ({ connector: await refreshConnectorTools(session, params.id) }),
  { authz: { enforcedBy: 'refreshConnectorTools (the tools the person’s own account sees)' } },
)
