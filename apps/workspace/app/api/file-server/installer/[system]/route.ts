import { apiRoute } from '@/lib/api/handler'
import { requireFileServer } from '@/lib/file-server/reach'
import { installerAddress } from '@/lib/file-server/release'

export const GET = apiRoute<{ system: string }>(
  async ({ session, params }) => {
    requireFileServer(session)
    return Response.redirect(await installerAddress(params.system), 302)
  },
  { authz: { sessionOnly: true, why: 'the same program for everyone; requireFileServer checks the file-server feature' } }
)
