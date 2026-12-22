import { apiRoute } from '@/lib/api/handler'
import { disconnectDevice } from '@/lib/cad/connection-service'

export const DELETE = apiRoute<{ deviceId: string }>(({ session, params }) => disconnectDevice(session, params.deviceId), {
  authz: { sessionOnly: true, why: 'a person disconnects their own machines only' },
})
