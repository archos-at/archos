import { apiRoute } from '@/lib/api/handler'
import { getConnector, removeConnector } from '@/lib/connectors/service'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => ({ connector: await getConnector(session, params.id) }), {
  authz: { enforcedBy: 'getConnector (the feature flag; the person’s own connector or one the office offers everybody)' },
})

export const DELETE = apiRoute<Params>(({ session, params, request }) => removeConnector(session, params.id, request), {
  authz: { enforcedBy: 'removeConnector (its owner; org:settings:manage for one the office offers everybody)' },
})
