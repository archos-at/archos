// @disk-inputs: public/**
/**
 * @vitest-environment node
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { artImage } from '@/lib/art'

const mockMiddleware = vi.fn()
const mockAuthkitMiddleware = vi.fn(() => mockMiddleware)

vi.doMock('@workos-inc/authkit-nextjs', () => ({
  authkitMiddleware: mockAuthkitMiddleware,
}))

describe('AuthKit v4 proxy', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockMiddleware.mockReset()
    vi.resetModules()
  })

  test('configures authkitMiddleware with public landing, AuthKit callback, and error pages allow-listed', async () => {
    await import('./proxy')

    expect(mockAuthkitMiddleware).toHaveBeenCalledWith(
      expect.objectContaining({
        middlewareAuth: expect.objectContaining({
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
            '/legal/(.*)',
            '/connect-server',
            '/api/file-server/connection',
            '/api/file-server/invitation',
            '/api/file-server/invitation/(.*)',
            '/api/file-server/sync',
            '/api/file-server/calls/(.*)',
          ],
        }),
      })
    )
  })

  test('leaves icons, riso art, manifest and robots.txt outside the auth redirect', async () => {
    const { config } = await import('./proxy')
    const matcher = new RegExp(`^${config.matcher[0]}$`)
    const publicFiles = [
      '/favicon.ico',
      '/icon.svg',
      '/apple-icon.png',
      '/manifest.webmanifest',
      '/robots.txt',
      '/sw.js',
      '/icons/icon-192.png',
      new URL(artImage('vignetten/bauplatz/empty').src, 'http://localhost').pathname,
    ]

    for (const path of publicFiles) expect(matcher.test(path), path).toBe(false)
    expect(matcher.test('/app/projects')).toBe(true)
  })

  test('keeps no picture in public/ that the auth redirect would take from a page without a session', async () => {
    const { config } = await import('./proxy')
    const matcher = new RegExp(`^${config.matcher[0]}$`)
    const pictures = readdirSync(join(process.cwd(), 'public')).filter((name) => /\.(avif|gif|jpe?g|png|svg|webp)$/.test(name))

    expect(pictures.filter((name) => matcher.test(`/${name}`))).toEqual([])
  })

  test('leaves the view libraries outside the auth redirect, since a sandboxed view fetches them without cookies', async () => {
    const { config } = await import('./proxy')
    const { viewLibraryUrl } = await import('@/lib/html-views/libraries')
    const matcher = new RegExp(`^${config.matcher[0]}$`)

    expect(matcher.test(viewLibraryUrl('three', 'three.module.js'))).toBe(false)
    expect(matcher.test('/view-libsx/a.js')).toBe(true)
  })

  test('leaves the PDF reader outside the auth redirect, since a review guest has no account', async () => {
    const { config } = await import('./proxy')
    const { loadPdfjs } = await import('@/features/knowledge/lib/pdfjs-runtime')
    const matcher = new RegExp(`^${config.matcher[0]}$`)

    expect(matcher.test((await loadPdfjs()).GlobalWorkerOptions.workerSrc)).toBe(false)
    expect(matcher.test('/pdfjsx/a.js')).toBe(true)
  })

  test('lets only the exact public file names past, not paths that start like them', async () => {
    const { config } = await import('./proxy')
    const matcher = new RegExp(`^${config.matcher[0]}$`)
    for (const path of ['/sw.jsx', '/swxjs', '/sw.js/x', '/robots.txt.bak', '/favicon.ico/x', '/faviconxico', '/manifest.webmanifest/x']) {
      expect(matcher.test(path), path).toBe(true)
    }
  })

  test('leaves the first-party PostHog relay outside the auth redirect', async () => {
    const { config } = await import('./proxy')
    const matcher = new RegExp(`^${config.matcher[0]}$`)

    for (const path of ['/ingest/e/', '/ingest/s/', '/ingest/flags/', '/ingest/static/recorder.js', '/ingest/array/phc_x/config.js']) {
      expect(matcher.test(path), path).toBe(false)
    }
    expect(matcher.test('/ingestion')).toBe(true)
    expect(matcher.test('/app/ingest/x')).toBe(true)
  })

  test('leaves the signed internal routes outside the proxy, and only them', async () => {
    const { config } = await import('./proxy')
    const { SIGNED_INTERNAL_PREFIX } = await import('@/lib/api/handler')
    const matcher = new RegExp(`^${config.matcher[0]}$`)

    for (const path of [`${SIGNED_INTERNAL_PREFIX}inbound-mail`, `${SIGNED_INTERNAL_PREFIX}any/nested/route`]) {
      expect(matcher.test(path), path).toBe(false)
    }
    for (const path of ['/api/internal/memory', '/api/internal/signedx/inbound-mail', '/api/internal/signed', '/app/api/internal/signed/x']) {
      expect(matcher.test(path), path).toBe(true)
    }
  })
})

const AUTHORIZE =
  'https://api.workos.com/user_management/authorize?client_id=test&redirect_uri=https%3A%2F%2Fapp.dev.piloti.at%2Fapi%2Fauth%2Fcallback'
const VERIFIER_COOKIE = 'wos-auth-verifier-1a2b3c4d=sealed-state; Path=/; Max-Age=600; Secure; HttpOnly; SameSite=lax'

function authkitRedirect(cookies: string[] = []): Response {
  const headers = new Headers({ location: AUTHORIZE })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(null, { status: 307, headers })
}

type ProxyResponse = Response | null | undefined | void

async function throughProxy(request: NextRequest, response: Response): Promise<ProxyResponse> {
  const { default: proxy } = await import('./proxy')
  mockMiddleware.mockResolvedValue(response)
  return proxy(request, {} as never)
}

function locationOf(response: ProxyResponse): URL {
  return new URL(response?.headers.get('location') ?? '', 'https://app.dev.piloti.at')
}

describe('a redirect that cannot complete', () => {
  test('is replaced by our sign-in route, without the router’s own query, when a browser opens an address the router fetched', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects/abc/chat?_rsc=1x&tab=files', {
      headers: { accept: 'text/html' },
    })

    const response = await throughProxy(request, authkitRedirect())

    expect(response?.status).toBe(307)
    expect(locationOf(response).pathname).toBe('/api/auth/signin')
    expect(locationOf(response).searchParams.get('returnPathname')).toBe('/app/projects/abc/chat?tab=files')
  })

  test('names the sign-in route by an absolute URL on the public origin', async () => {
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.dev.piloti.at/api/auth/callback')
    const request = new NextRequest('http://frontend:3000/app/projects', { headers: { accept: 'text/html' } })

    const location = (await throughProxy(request, authkitRedirect()))?.headers.get('location') ?? ''

    expect(() => new URL(location)).not.toThrow()
    expect(new URL(location).origin).toBe('https://app.dev.piloti.at')
    expect(new URL(location).pathname).toBe('/api/auth/signin')
    vi.unstubAllEnvs()
  })

  test('falls back to the request origin when no redirect URI is configured', async () => {
    vi.stubEnv('WORKOS_REDIRECT_URI', '')
    vi.stubEnv('NEXT_PUBLIC_WORKOS_REDIRECT_URI', '')
    const request = new NextRequest('https://app.dev.piloti.at/app/projects', { headers: { accept: 'text/html' } })

    const location = (await throughProxy(request, authkitRedirect()))?.headers.get('location') ?? ''

    expect(new URL(location).origin).toBe('https://app.dev.piloti.at')
    vi.unstubAllEnvs()
  })

  test('is replaced even when AuthKit only clears a stale verifier', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects')
    const clearing = 'wos-auth-verifier-1a2b3c4d=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=lax'

    const response = await throughProxy(request, authkitRedirect([clearing]))

    expect(locationOf(response).pathname).toBe('/api/auth/signin')
  })

  test('is answered 303 for a non-GET so the browser fetches the sign-in page with GET', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects', { method: 'POST' })

    const response = await throughProxy(request, authkitRedirect())

    expect(response?.status).toBe(303)
  })

  test('carries what AuthKit was setting, and stays uncacheable', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects')
    const clearing = 'wos-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=lax'

    const response = await throughProxy(request, authkitRedirect([clearing]))

    expect(response?.headers.getSetCookie()).toEqual([clearing])
    expect(response?.headers.get('cache-control')).toBe('no-store')
  })
})

describe('a page the open app fetches after the session has ended', () => {
  const fetched = (path: string, dest: string) =>
    new NextRequest(`https://app.dev.piloti.at${path}`, { headers: { 'sec-fetch-dest': dest } })

  test('is refused in place, so Next opens the address instead of waiting for a connection', async () => {
    const response = await throughProxy(fetched('/app/projects?_rsc=1x', 'empty'), authkitRedirect())

    expect(response?.status).toBe(401)
    expect(response?.headers.get('location')).toBeNull()
    expect(response?.headers.get('content-type')).toBe('text/plain')
    expect(response?.headers.get('cache-control')).toBe('no-store')
  })

  test('says the words on which AuthKit reloads a tab the person comes back to', async () => {
    const response = await throughProxy(fetched('/app/projects', 'empty'), authkitRedirect())
    expect(await response?.text()).toBe('Failed to fetch')
  })

  test.each([
    ['a page fetch', { accept: '*/*' }],
    ['a server action', { accept: 'text/x-component', 'next-action': 'a1' }],
  ])('refuses %s in place too when the browser does not say what it fetches for', async (_kind, headers) => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects', { headers })
    expect((await throughProxy(request, authkitRedirect()))?.status).toBe(401)
  })

  test('leads a browser that does not say so to the sign-in when it opens the address', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects', { headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } })
    expect(locationOf(await throughProxy(request, authkitRedirect())).pathname).toBe('/api/auth/signin')
  })

  test('still leads to the sign-in when the browser itself opens the address', async () => {
    const response = await throughProxy(fetched('/app/projects', 'document'), authkitRedirect())

    expect(locationOf(response).pathname).toBe('/api/auth/signin')
  })

  test('leads to the sign-in when the service worker hands the opened page on', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects', {
      headers: { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'empty' },
    })
    expect(locationOf(await throughProxy(request, authkitRedirect())).pathname).toBe('/api/auth/signin')
  })

  test.each(['/app/projects', '/api/documents'])('marks the refusal of %s, so the page knows the session is over', async (path) => {
    const response = await throughProxy(fetched(path, 'empty'), authkitRedirect())

    expect(response?.status).toBe(401)
    expect(response?.headers.get('x-signed-out')).toBe('1')
  })

  test('passes a signed-in answer through', async () => {
    const response = await throughProxy(fetched('/app/projects?_rsc=1x', 'empty'), NextResponse.next())

    expect(response?.status).toBe(200)
  })
})

describe('a redirect that can complete', () => {
  test('is left to AuthKit when it carries the verifier cookie', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects', { headers: { accept: 'text/html' } })

    const response = await throughProxy(request, authkitRedirect([VERIFIER_COOKIE]))

    expect(response?.headers.get('location')).toBe(AUTHORIZE)
  })

  test('is left alone when it is a prefetch: nobody is waiting for a login on a speculative load', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects', {
      headers: { 'next-router-prefetch': '1' },
    })

    const response = await throughProxy(request, authkitRedirect())

    expect(response?.headers.get('location')).toBe(AUTHORIZE)
  })

  test('is left alone when it is not a WorkOS authorization redirect', async () => {
    const request = new NextRequest('https://app.dev.piloti.at/app/projects')
    const landing = () => new Response(null, { status: 307, headers: { location: 'https://dev.piloti.at/sign-in' } })

    const response = await throughProxy(request, landing())

    expect(response?.headers.get('location')).toBe('https://dev.piloti.at/sign-in')
  })
})

describe('a request that carries a session and is still sent to sign in', () => {
  const SESSION = 'sealed-session-value'
  const withSession = () =>
    new NextRequest('https://app.dev.piloti.at/app/projects', { headers: { cookie: `wos-session=${SESSION}` } })

  test('is reported with its size, its kind and whether the redirect can complete', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await throughProxy(withSession(), authkitRedirect([VERIFIER_COOKIE]))

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('session cookie present'),
      expect.objectContaining({
        path: '/app/projects',
        cookieBytes: SESSION.length,
        redirectCarriesVerifier: true,
      })
    )
    expect(JSON.stringify(warn.mock.calls)).not.toContain(SESSION)
    warn.mockRestore()
  })

  test('counts a session split across chunks as one, with its whole size', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const chunked = new NextRequest('https://app.dev.piloti.at/app/projects', {
      headers: { cookie: 'wos-session.0=aaaa; wos-session.1=bb; wos-session-other=x' },
    })

    await throughProxy(chunked, authkitRedirect([VERIFIER_COOKIE]))

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('session cookie present'),
      expect.objectContaining({ cookieBytes: 6, cookieChunks: 2 })
    )
    warn.mockRestore()
  })

  test('stays quiet for a signed-out request, which is the ordinary case', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await throughProxy(
      new NextRequest('https://app.dev.piloti.at/app/projects'),
      authkitRedirect([VERIFIER_COOKIE])
    )

    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  test('stays quiet when the redirect is not to WorkOS', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const landing = new Response(null, { status: 307, headers: { location: 'https://dev.piloti.at/sign-in' } })

    await throughProxy(withSession(), landing)

    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('the signed_in cookie for the website', () => {
  const ENV_KEYS = ['REQUIRE_AUTH', 'WORKOS_REDIRECT_URI', 'LANDING_URL', 'WORKOS_COOKIE_MAX_AGE'] as const
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]))

  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.dev.piloti.at/api/auth/callback')
    vi.stubEnv('LANDING_URL', 'https://dev.piloti.at')
    vi.stubEnv('WORKOS_COOKIE_MAX_AGE', undefined)
  })

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) vi.stubEnv(key, undefined)
      else vi.stubEnv(key, saved[key])
    }
  })

  const request = (cookie?: string, path = '/app/projects') =>
    new NextRequest(`https://app.dev.piloti.at${path}`, cookie ? { headers: { cookie } } : undefined)
  const passThrough = (cookies: string[] = []) => {
    const headers = new Headers()
    for (const cookie of cookies) headers.append('set-cookie', cookie)
    return new Response(null, { status: 200, headers })
  }
  const signedInCookie = (response: ProxyResponse) =>
    response?.headers.getSetCookie().find((cookie) => cookie.startsWith('signed_in=')) ?? null

  test('is set on the parent domain when a request arrives with a session AuthKit kept', async () => {
    const response = await throughProxy(request('wos-session=sealed'), passThrough())

    expect(signedInCookie(response)).toBe(
      `signed_in=1; Path=/; Max-Age=${60 * 60 * 24 * 400}; SameSite=Lax; Domain=dev.piloti.at; Secure`
    )
  })

  test('is set for a session split into chunks, and after a refresh that rewrites it', async () => {
    const refreshed = passThrough(['wos-session.0=new; Path=/; HttpOnly', 'wos-session.1=; Path=/; Max-Age=0'])

    const response = await throughProxy(request('wos-session.0=a; wos-session.1=b'), refreshed)

    expect(signedInCookie(response)).toMatch(/^signed_in=1;/)
  })

  test('is not written again while the browser already holds it', async () => {
    const response = await throughProxy(request('wos-session=sealed; signed_in=1'), passThrough())

    expect(signedInCookie(response)).toBeNull()
  })

  test('is cleared with its Domain and Path when a request arrives without a session', async () => {
    const response = await throughProxy(request('signed_in=1', '/'), passThrough())

    expect(signedInCookie(response)).toBe(
      'signed_in=; Path=/; Max-Age=0; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Domain=dev.piloti.at; Secure'
    )
  })

  test('is cleared when AuthKit discards an expired or invalid session', async () => {
    const clearing = passThrough(['wos-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=lax'])

    const response = await throughProxy(request('wos-session=stale; signed_in=1', '/'), clearing)

    expect(signedInCookie(response)).toMatch(/^signed_in=; Path=\/; Max-Age=0;/)
  })

  test('is cleared when AuthKit sends the request to sign in, on the rerouted answer', async () => {
    const response = await throughProxy(request('wos-session=stale; signed_in=1'), authkitRedirect())

    expect(locationOf(response).pathname).toBe('/api/auth/signin')
    expect(signedInCookie(response)).toMatch(/^signed_in=; Path=\/; Max-Age=0;/)
  })

  test('is never written when the website is not on the app’s parent domain', async () => {
    vi.stubEnv('LANDING_URL', 'https://elsewhere.example')

    const response = await throughProxy(request('wos-session=sealed'), passThrough())

    expect(signedInCookie(response)).toBeNull()
  })

  test('is never written with auth switched off', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'false')

    const response = await throughProxy(request('wos-session=sealed'), passThrough())

    expect(signedInCookie(response)).toBeNull()
  })
})

describe('the root address', () => {
  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.dev.piloti.at/api/auth/callback')
    vi.stubEnv('LANDING_URL', 'https://dev.piloti.at')
  })
  afterEach(() => vi.unstubAllEnvs())

  const root = (query = '', headers: Record<string, string> = {}) =>
    new NextRequest(`https://app.dev.piloti.at/${query}`, { headers: { 'sec-fetch-dest': 'document', ...headers } })
  const answering = (...cookies: string[]) => {
    const headers = new Headers()
    for (const cookie of cookies) headers.append('set-cookie', cookie)
    return new Response(null, { status: 200, headers })
  }

  test('asks a person whose session ran out to sign in, instead of showing the website', async () => {
    const response = await throughProxy(root('', { cookie: 'wos-session=stale' }), answering('wos-session=; Path=/; Max-Age=0'))

    expect(response?.status).toBe(307)
    expect(locationOf(response).pathname).toBe('/api/auth/signin')
    expect(response?.headers.getSetCookie()).toContain('wos-session=; Path=/; Max-Age=0')
  })

  test('leads a visitor who asked to sign in there with an HTTP redirect, before any page is streamed', async () => {
    const response = await throughProxy(root('?sign-in'), answering())

    expect(response?.status).toBe(307)
    expect(response?.headers.get('location')).toBe('https://app.dev.piloti.at/api/auth/signin')
  })

  test('shows any other signed-out visitor the website, or the sign-in where there is none', async () => {
    expect((await throughProxy(root(), answering()))?.headers.get('location')).toBe('https://dev.piloti.at')

    vi.stubEnv('LANDING_URL', undefined)
    expect(locationOf(await throughProxy(root(), answering())).pathname).toBe('/api/auth/signin')
  })

  test('is left to the page for a person whose session was refreshed, and without required sign-in', async () => {
    const refreshed = await throughProxy(root('?sign-in', { cookie: 'wos-session=old' }), answering('wos-session=new; Path=/'))
    expect(refreshed?.status).toBe(200)

    vi.stubEnv('REQUIRE_AUTH', 'false')
    expect((await throughProxy(root(), answering()))?.status).toBe(200)
  })

  test('still redirects a monitor, which says neither what it fetches for nor that it wants HTML', async () => {
    const monitor = new NextRequest('https://app.dev.piloti.at/?sign-in', { headers: { accept: '*/*' } })

    expect((await throughProxy(monitor, answering()))?.status).toBe(307)
  })

  test.each(['/', '/?sign-in', '/api/auth/signin'])(
    'answers a script that fetches %s signed out, so the router opens it as a document and no verifier is minted',
    async (path) => {
      const fetched = new NextRequest(`https://app.dev.piloti.at${path}`, { headers: { rsc: '1', 'sec-fetch-dest': 'empty' } })

      const response = await throughProxy(fetched, answering())

      expect(response?.status).toBe(401)
      expect(response?.headers.get('x-signed-out')).toBe('1')
      expect(response?.headers.getSetCookie()).toEqual([])
    }
  )
})

describe('a /dev preview asked for in a language', () => {
  const localeOf = async (url: string, cookie = ''): Promise<string | undefined> => {
    const { inPreviewLanguage } = await import('./proxy')
    const request = new NextRequest(url, { headers: { 'accept-language': 'en-US', ...(cookie ? { cookie } : {}) } })
    return inPreviewLanguage(request).cookies.get('locale')?.value
  }

  beforeEach(() => vi.resetModules())
  afterEach(() => vi.unstubAllEnvs())

  test('is drawn in it, whatever the capture browser sends or an earlier visit left', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(await localeOf('http://localhost:3311/dev/atoms?lang=de')).toBe('de')
    expect(await localeOf('http://localhost:3311/dev/atoms?lang=en', 'locale=de')).toBe('en')
  })

  test('leaves every other request’s language to its own cookie', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(await localeOf('http://localhost:3311/dev/atoms', 'locale=de')).toBe('de')
    expect(await localeOf('http://localhost:3311/dev/atoms?lang=xx')).toBeUndefined()
    expect(await localeOf('http://localhost:3311/app/projects?lang=de')).toBeUndefined()
    vi.stubEnv('NODE_ENV', 'production')
    expect(await localeOf('http://localhost:3311/dev/atoms?lang=de')).toBeUndefined()
  })
})
