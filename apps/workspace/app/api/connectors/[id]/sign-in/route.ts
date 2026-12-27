import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { beginConnectorSignIn, signOutOfConnector } from '@/lib/connectors/signing-in'
import { connectorSignInSchema } from '@/lib/connectors/wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) =>
    beginConnectorSignIn(session, params.id, await parseJsonBody(request, connectorSignInSchema), request),
  { authz: { enforcedBy: 'beginConnectorSignIn (a connector the person sees; the sign-in is theirs alone)' } },
)

export const DELETE = apiRoute<Params>(async ({ session, params, request }) => ({ connector: await signOutOfConnector(session, params.id, request) }), {
  authz: { enforcedBy: 'signOutOfConnector (only the person’s own sign-in)' },
})
