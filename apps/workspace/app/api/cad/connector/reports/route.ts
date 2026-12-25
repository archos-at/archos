import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { requireDevice } from '@/lib/cad/connector-service'
import { acceptReport } from '@/lib/cad/computer-reports'
import { cadReportSchema } from '@/lib/cad/report-wire'
import { fromMachine } from '@/lib/cad/wire'
import { CAD_REPORT_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute(
  async ({ request }) => {
    const device = await requireDevice(request)
    await enforceLimit(CAD_REPORT_LIMIT, device.id)
    await acceptReport(device, await parseJsonBody(request, fromMachine(cadReportSchema)))
  },
  { why: 'a machine has no session: requireDevice checks its token, and it reports on itself for its own person only' }
)
