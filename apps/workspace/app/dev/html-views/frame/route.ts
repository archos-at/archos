import { htmlViewResponse, isFramedRequest } from '@/lib/html-views/respond'
import { DEV_HTML_VIEW_FIXTURES } from '../fixtures'

export function GET(request: Request): Response {
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 })
  if (!isFramedRequest(request)) return new Response(null, { status: 403 })
  const name = new URL(request.url).searchParams.get('fixture') === 'mail' ? 'mail' : 'rooms'
  const fixture = DEV_HTML_VIEW_FIXTURES[name]
  return htmlViewResponse(fixture.html, { trust: fixture.trust, filename: fixture.filename })
}
