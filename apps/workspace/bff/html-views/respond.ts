import 'server-only'
import { randomBytes } from 'node:crypto'
import { ApiError } from '@/lib/api/errors'
import { contentDisposition } from '@/lib/documents/content-disposition'
import { composeHtmlView, htmlViewResponsePolicy } from './compose'
import type { HtmlViewTrust } from './protocol'

export const HTML_VIEW_MAX_BYTES = 1024 * 1024

export function isFramedRequest(request: Request): boolean {
  return request.headers.get('sec-fetch-dest') === 'iframe'
}

export function refuseUnframedView(request: Request): void {
  if (!isFramedRequest(request)) {
    throw new ApiError(
      403,
      'FRAME_ONLY',
      'An HTML view opens only inside the workspace; open the document there instead.'
    )
  }
}

export function htmlViewResponse(
  html: string,
  options: { trust: HtmlViewTrust; filename: string; etag?: string }
): Response {
  const nonce = options.trust === 'foreign' ? randomBytes(18).toString('base64url') : undefined
  const policy = { trust: options.trust, nonce }
  return new Response(composeHtmlView(html, policy), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Disposition': contentDisposition('inline', options.filename),
      'Content-Security-Policy': htmlViewResponsePolicy(policy),
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'no-referrer',
      'X-DNS-Prefetch-Control': 'off',
      'Cache-Control': 'private, no-store',
      ...(options.etag ? { ETag: options.etag } : {}),
    },
  })
}
