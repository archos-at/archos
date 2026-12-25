import { apiRoute } from '@/lib/api/handler'
import { endOfficeComputer } from '@/lib/cad/office-computers'

export const DELETE = apiRoute<{ deviceId: string }>(({ session, params, request }) => endOfficeComputer(session, params.deviceId, request), {
  authz: { enforcedBy: 'endOfficeComputer (canManageMembers, and again as a condition of the query)' },
})
