import { apiRoute } from '@/lib/api/handler'
import { getInstaller } from '@/lib/cad/connection-service'

export const GET = apiRoute<{ system: string }>(({ session, params }) => Promise.resolve(getInstaller(session, params.system)), {
  authz: { sessionOnly: true, why: 'the same installer for everyone; the service checks the cad-connector feature' },
})
