import { apiRoute } from '@/lib/api/handler'
import { createCode, getConnection } from '@/lib/cad/connection-service'

const OWN = 'a person sees and connects their own machines only; the service checks the cad-connector feature'

export const GET = apiRoute(({ session }) => getConnection(session), { authz: { sessionOnly: true, why: OWN } })

export const POST = apiRoute(({ session }) => createCode(session), { authz: { sessionOnly: true, why: OWN }, status: 201 })
