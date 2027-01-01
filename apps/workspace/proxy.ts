import { authkitMiddleware } from '@workos-inc/authkit-nextjs'
import { NextRequest, NextResponse, type NextFetchEvent } from 'next/server'
import { LOCALE_COOKIE, isLocale } from '@/i18n/config'
import { isAuthRequired } from '@/lib/auth/auth-required'
import { SIGNED_IN_COOKIE_NAME, serializeSignedInCookie, signedInCookieScopeFromEnv } from '@/lib/auth/signed-in-cookie'
import { SIGNED_OUT_HEADER } from '@/shared/session/signed-out-answer'

const middleware = authkitMiddleware({
  debug: process.env.NODE_ENV === 'development',
  middlewareAuth: {
    enabled: isAuthRequired(),
    unauthenticatedPaths: [
      '/',
      '/api/healthz',
      '/api/health',
      '/api/auth/callback',
      '/api/auth/signin',
      '/api/auth/websocket-scope',
      '/auth/error',
      '/api/internal/(.*)',
      '/api/mcp',
      '/api/mcp/server-card',
      '/api/a2a',
      '/api/platform/mcp',
      '/api/connectors/client-metadata',
      '/api/webhooks/posthog-support',
      '/.well-known/(.*)',
      '/api/documents/(.*)/image',
      '/api/documents/upload-links/(.*)',
      '/g',
      '/g/(.*)',
      '/api/guest/(.*)',
      '/api/cad/connector/(.*)',
      '/api/cad/installer/reports',
      '/api/releases/(.*)',
      '/legal/(.*)',
      '/connect-server',
      '/api/file-server/connection',
      '/api/file-server/invitation',
      '/api/file-server/invitation/(.*)',
      '/api/file-server/sync',
      '/api/file-server/calls/(.*)',
    ],
  },
})

export default async function proxy(request: NextRequest, event: NextFetchEvent) {
  const response = await middleware(inPreviewLanguage(request), event)
  if (!response) return response
  warnIfSessionIsDiscarded(request, response)
  if (isScriptFetch(request) && isAuthorizeRedirect(response.headers.get('location'))) return signedOutAnswer()
  if (declaresAScriptFetch(request) && leadsWhereAScriptCannotFollow(request, response)) return signedOutAnswer()
  const signedInCookie = signedInCookieFor(request, response)
  const answer = signedOutAtTheRoot(request, response) ?? rerouteIncompleteSignIn(request, response)
  if (signedInCookie) answer.headers.append('set-cookie', signedInCookie)
  return answer
}

export function inPreviewLanguage(request: NextRequest): NextRequest {
  if (process.env.NODE_ENV !== 'development' || !request.nextUrl.pathname.startsWith('/dev/')) return request
  const asked = request.nextUrl.searchParams.get('lang')
  if (!isLocale(asked)) return request
  const preview = new NextRequest(request)
  preview.cookies.set(LOCALE_COOKIE, asked)
  return preview
}

const SESSION_COOKIE_NAME = process.env.WORKOS_COOKIE_NAME || 'wos-session'

const SESSION_CHUNK_PREFIX = `${SESSION_COOKIE_NAME}.`

function isSessionCookie(name: string): boolean {
  if (name === SESSION_COOKIE_NAME) return true
  return name.startsWith(SESSION_CHUNK_PREFIX) && /^\d+$/.test(name.slice(SESSION_CHUNK_PREFIX.length))
}

function sessionCookies(request: NextRequest): { name: string; value: string }[] {
  return request.cookies.getAll().filter(({ name }) => isSessionCookie(name))
}

function warnIfSessionIsDiscarded(request: NextRequest, response: Response): void {
  if (!isAuthorizeRedirect(response.headers.get('location'))) return
  const cookies = sessionCookies(request)
  if (cookies.length === 0) return

  console.warn('[auth] session cookie present, but AuthKit is sending the request to sign in again', {
    path: request.nextUrl.pathname,
    cookieBytes: cookies.reduce((bytes, { value }) => bytes + value.length, 0),
    cookieChunks: cookies.length,
    redirectCarriesVerifier: carriesVerifierCookie(response),
    requestKind: request.headers.get('rsc') === '1' ? 'rsc' : request.headers.get('accept') ?? 'unknown',
  })
}

const SIGN_IN_PATH = '/api/auth/signin'
const AUTHORIZE_PATH_SUFFIX = '/user_management/authorize'
const VERIFIER_COOKIE_PREFIX = 'wos-auth-verifier'

function isAuthorizeRedirect(location: string | null): boolean {
  if (!location) return false
  try {
    return new URL(location).pathname.endsWith(AUTHORIZE_PATH_SUFFIX)
  } catch {
    return false
  }
}

function opensAPage(request: NextRequest): boolean {
  return request.headers.get('sec-fetch-mode') === 'navigate'
}

function isScriptFetch(request: NextRequest): boolean {
  if (opensAPage(request)) return false
  const destination = request.headers.get('sec-fetch-dest')
  if (destination) return destination === 'empty'
  return request.headers.has('next-action') || request.headers.get('accept')?.includes('text/html') === false
}

function declaresAScriptFetch(request: NextRequest): boolean {
  return !opensAPage(request) && request.headers.get('sec-fetch-dest') === 'empty'
}

function leadsWhereAScriptCannotFollow(request: NextRequest, response: Response): boolean {
  return request.nextUrl.pathname === SIGN_IN_PATH || isSignedOutAtTheRoot(request, response)
}

const AUTHKIT_RELOADS_ON = 'Failed to fetch'

function signedOutAnswer(): Response {
  return new NextResponse(AUTHKIT_RELOADS_ON, {
    status: 401,
    headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', [SIGNED_OUT_HEADER]: '1' },
  })
}

function carriesVerifierCookie(response: Response): boolean {
  return response.headers.getSetCookie().some((cookie) => {
    const [pair] = cookie.split(';', 1)
    const separator = pair.indexOf('=')
    if (separator < 0) return false
    const name = pair.slice(0, separator).trim()
    const value = pair.slice(separator + 1).trim()
    const isVerifier = name === VERIFIER_COOKIE_PREFIX || name.startsWith(`${VERIFIER_COOKIE_PREFIX}-`)
    return isVerifier && value !== ''
  })
}

function isPrefetch(request: NextRequest): boolean {
  return (
    request.headers.get('purpose') === 'prefetch' ||
    (request.headers.get('sec-purpose') ?? '').includes('prefetch') ||
    request.headers.has('next-router-prefetch')
  )
}

function returnPathnameFor(request: NextRequest): string | null {
  const { pathname, searchParams } = request.nextUrl
  if (pathname.startsWith('/api/')) return null

  const params = new URLSearchParams(searchParams)
  params.delete('_rsc')
  const query = params.toString()
  return query ? `${pathname}?${query}` : pathname
}

// Absolute on purpose: Next's middleware adapter threw "Invalid URL" on a relative Location and every rerouted request answered 500 (staging, 2026-11-04).
function publicOrigin(request: NextRequest): string {
  const configured = process.env.WORKOS_REDIRECT_URI ?? process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI
  try {
    if (configured) return new URL(configured).origin
  } catch {
    // An unparseable setting falls back to the request, as with none.
  }
  return request.nextUrl.origin
}

function rerouteIncompleteSignIn(request: NextRequest, response: Response): Response {
  if (response.status < 300 || response.status >= 400) return response
  if (!isAuthorizeRedirect(response.headers.get('location'))) return response
  if (carriesVerifierCookie(response)) return response
  if (isPrefetch(request)) return response

  const returnPathname = returnPathnameFor(request)
  return toSignIn(request, response, returnPathname ? `?returnPathname=${encodeURIComponent(returnPathname)}` : '')
}

function toSignIn(request: NextRequest, response: Response, query = ''): Response {
  return redirectFrom(request, response, `${publicOrigin(request)}${SIGN_IN_PATH}${query}`)
}

function redirectFrom(request: NextRequest, response: Response, location: string): Response {
  const rerouted = new NextResponse(null, {
    status: request.method === 'GET' || request.method === 'HEAD' ? 307 : 303,
    headers: { location },
  })
  for (const cookie of response.headers.getSetCookie()) rerouted.headers.append('set-cookie', cookie)
  rerouted.headers.set('cache-control', 'no-store')
  return rerouted
}

function clearsSession(response: Response): boolean {
  let cleared = false
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';', 1)
    const separator = pair.indexOf('=')
    if (separator < 0 || !isSessionCookie(pair.slice(0, separator).trim())) continue
    if (pair.slice(separator + 1).trim() !== '') return false
    cleared = true
  }
  return cleared
}

function keepsSession(request: NextRequest, response: Response): boolean {
  return sessionCookies(request).length > 0 && !clearsSession(response)
}

function isSignedOutAtTheRoot(request: NextRequest, response: Response): boolean {
  return isAuthRequired() && request.nextUrl.pathname === '/' && !isPrefetch(request) && !keepsSession(request, response)
}

/** An app installed before its start address was /app opens `/`, so a session that ran out leads to the sign-in, not the website. */
function signedOutAtTheRoot(request: NextRequest, response: Response): Response | null {
  if (!isSignedOutAtTheRoot(request, response)) return null
  const landingUrl = process.env.LANDING_URL
  const wantsSignIn = request.nextUrl.searchParams.has('sign-in') || sessionCookies(request).length > 0
  return wantsSignIn || !landingUrl ? toSignIn(request, response) : redirectFrom(request, response, landingUrl)
}

function signedInCookieFor(request: NextRequest, response: Response): string | null {
  if (!isAuthRequired()) return null
  const scope = signedInCookieScopeFromEnv()
  if (!scope) return null

  const signedIn =
    keepsSession(request, response) && !isAuthorizeRedirect(response.headers.get('location'))
  const marked = request.cookies.get(SIGNED_IN_COOKIE_NAME)?.value === '1'
  return signedIn === marked ? null : serializeSignedInCookie(scope, signedIn)
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico$|icon\\.svg$|apple-icon\\.png$|manifest\\.webmanifest$|robots\\.txt$|sw\\.js$|icons/|art/|view-libs/|pdfjs/|public|api/healthz|ingest/|api/internal/signed/).*)',
  ],
}
