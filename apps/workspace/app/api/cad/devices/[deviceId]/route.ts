import { apiRoute } from '@/lib/api/handler'
import { disconnectDevice } from '@/lib/cad/connection-service'

export const DELETE = apiRoute<{ deviceId: string }>(({ session, params, request }) => disconnectDevice(session, params.deviceId, request), {
  authz: { sessionOnly: true, why: 'a person disconnects their own machines only' },
})
