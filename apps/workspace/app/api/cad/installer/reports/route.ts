import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { clientOf } from '@/lib/api/client-address'
import { acceptInstallerReport } from '@/lib/cad/installer-reports'
import { cadInstallerReportSchema } from '@/lib/cad/report-wire'
import { fromMachine } from '@/lib/cad/wire'
import { CAD_INSTALLER_REPORT_CLIENT_LIMIT, CAD_INSTALLER_REPORT_INSTALL_LIMIT, CAD_INSTALLER_REPORT_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'
import { unlinkableClient } from '@/lib/limits/subject'

export const POST = publicApiRoute(
  async ({ request }) => {
    await enforceLimit(CAD_INSTALLER_REPORT_CLIENT_LIMIT, unlinkableClient(clientOf(request)))
    await enforceLimit(CAD_INSTALLER_REPORT_LIMIT, 'deployment')
    const report = await parseJsonBody(request, fromMachine(cadInstallerReportSchema))
    await enforceLimit(CAD_INSTALLER_REPORT_INSTALL_LIMIT, report.install)
    acceptInstallerReport(report)
  },
  {
    why: 'an installer runs before anyone signs in: what it sends is anonymous, counted by a stand-in for its address, and kept under a random id only',
    status: 202,
  }
)
