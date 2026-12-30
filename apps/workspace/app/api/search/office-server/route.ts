import { NextResponse } from 'next/server'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { searchOfficeServer } from '@/lib/file-server/service'
import { officeSearchSchema } from '@/lib/file-server/wire'
import { FILE_SERVER_CALL_LIMIT } from '@/lib/limits/catalog'

export const POST = apiRoute(
  async ({ session, request }) => NextResponse.json(await searchOfficeServer(session, await parseJsonBody(request, officeSearchSchema), request.signal)),
  {
    authz: { enforcedBy: 'searchOfficeServer: file-server flag, listProjects (project:view per project), then browseServer per project (requireProjectAccess project:view; only its linked folders)' },
    limits: { rule: FILE_SERVER_CALL_LIMIT },
  }
)
