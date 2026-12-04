import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { startZipDownload } from '@/lib/documents/zip-archive/service'
import { zipRequestSchema } from '@/lib/documents/zip-archive/zip-request'

export const POST = apiRoute(
  async ({ session, request }) => startZipDownload(session, await parseJsonBody(request, zipRequestSchema)),
  {
    authz: {
      enforcedBy:
        'startZipDownload -> planZip: requireProjectAccess (project:view) and its hidden folders on a project | any member on the office shelf | requirePersonalShelfDoor on the caller’s own shelf; the documents query ANDs documentVisibleTo(memberReader)',
    },
    status: 202,
  }
)
