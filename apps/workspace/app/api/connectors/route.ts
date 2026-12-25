import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { addConnector, listConnectors } from '@/lib/connectors/service'
import { connectorAddSchema } from '@/lib/connectors/wire'

export const GET = apiRoute(({ session }) => listConnectors(session), {
  authz: { enforcedBy: 'listConnectors (the feature flag; only the person’s own connectors and the ones the office offers everybody)' },
})

export const POST = apiRoute(
  async ({ session, request }) => ({ connector: await addConnector(session, await parseJsonBody(request, connectorAddSchema), request) }),
  {
    authz: { enforcedBy: 'addConnector (the feature flag; the office lets members add their own; org:settings:manage to offer one to everybody)' },
    status: 201,
  },
)
