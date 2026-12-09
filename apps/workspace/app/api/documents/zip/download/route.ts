import { apiRoute, parseFormData } from '@/lib/api/handler'
import { streamZipDownload, zipRequestIn } from '@/lib/documents/zip-archive/service'

export const POST = apiRoute(
  async ({ session, request }) => streamZipDownload(session, zipRequestIn(await parseFormData(request)), request.signal),
  {
    authz: {
      enforcedBy:
        'streamZipDownload -> planZip: requireProjectAccess (project:view) and its hidden folders on a project | any member on the office shelf | requirePersonalShelfDoor on the caller’s own shelf; the documents query ANDs documentVisibleTo(memberReader), and getAccessibleDocument is asked for each document before the file service packs it',
    },
  }
)
