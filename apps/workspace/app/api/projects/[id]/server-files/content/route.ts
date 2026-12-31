import { apiRoute, parseQuery } from '@/lib/api/handler'
import { contentDisposition } from '@/lib/documents/content-disposition'
import { isPagePicture } from '@/lib/documents/preview-types'
import { readServerFile } from '@/lib/file-server/service'
import { serverFileQuery } from '@/lib/file-server/wire'
import { FILE_SERVER_CALL_LIMIT } from '@/lib/limits/catalog'

const shownInBrowser = (mimeType: string): boolean => mimeType === 'application/pdf' || isPagePicture(mimeType)

export const GET = apiRoute<{ id: string }>(
  async ({ session, params, request }) => {
    const { path, viewer } = parseQuery(request, serverFileQuery)
    const file = await readServerFile(session, params.id, path, request.signal, viewer ? 'pdf' : 'download')
    return new Response(file.stream, {
      headers: {
        'Content-Type': file.mimeType,
        'Content-Length': String(file.size),
        'Content-Disposition': contentDisposition(shownInBrowser(file.mimeType) ? 'inline' : 'attachment', file.name),
        'Last-Modified': new Date(file.modified).toUTCString(),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  },
  { authz: { enforcedBy: 'readServerFile (file-server flag + requireProjectAccess project:view; only the folders linked to the project)' }, limits: { rule: FILE_SERVER_CALL_LIMIT } }
)
