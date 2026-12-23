import { apiRoute } from '@/lib/api/handler'
import { iconResponse } from '@/lib/connectors/icon-response'
import { getConnectorIcon } from '@/lib/connectors/service'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params, request }) => iconResponse(request, await getConnectorIcon(session, params.id)), {
  authz: { enforcedBy: 'getConnectorIcon (the feature flag; the person’s own connector or one the office offers everybody)' },
})
