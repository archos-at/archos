import { apiRoute } from '@/lib/api/handler'
import { listOfficeComputers } from '@/lib/cad/office-computers'

export const GET = apiRoute(({ session }) => listOfficeComputers(session), {
  authz: { enforcedBy: 'listOfficeComputers (canManageMembers, and again as a condition of the query)' },
})
