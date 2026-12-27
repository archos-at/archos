import { apiRoute, parseQuery } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { downloadLogQuerySchema } from '@/lib/organizations/organization-wire'
import { listDownloadLog } from '@/lib/download-log/service'

export const GET = apiRoute(
  async ({ session, request }) => listDownloadLog(session, parseQuery(request, downloadLogQuerySchema), request),
  { authz: { permission: ORG_PERMISSIONS.downloadLogView } }
)
