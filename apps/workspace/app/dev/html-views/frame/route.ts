import { contentDisposition } from '@/lib/documents/content-disposition'
import { htmlViewResponse, isFramedRequest } from '@/lib/html-views/respond'
import { DEV_HTML_VIEW_FIXTURES } from '../fixtures'

const SANDBOXED_FILE_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox"

export function GET(request: Request): Response {
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 })
  const url = new URL(request.url)
  const requested = url.searchParams.get('fixture')
  const fixture =
    DEV_HTML_VIEW_FIXTURES[
      requested === 'mail' || requested === 'routes' || requested === 'areas' || requested === 'asks'
        ? requested
        : 'rooms'
    ]
  if (url.searchParams.get('download') === '1') {
    return new Response(fixture.html, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': contentDisposition('attachment', fixture.filename),
        'Content-Security-Policy': SANDBOXED_FILE_POLICY,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-cache',
      },
    })
  }
  if (!isFramedRequest(request)) return new Response(null, { status: 403 })
  return htmlViewResponse(fixture.html, { trust: fixture.trust, filename: fixture.filename })
}
