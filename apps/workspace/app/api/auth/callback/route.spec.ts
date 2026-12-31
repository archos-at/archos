/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { CallbackError, authkit, authkitOptions, captureServer } = vi.hoisted(() => {
  class CallbackError extends Error {
    readonly code: string

    constructor(code: string) {
      super(code)
      this.name = 'CallbackError'
      this.code = code
    }
  }

  return {
    CallbackError,
    authkit: vi.fn(async (_request: Request) => new Response('authkit', { status: 307 })),
    authkitOptions: {} as {
      onSuccess?: (data: unknown) => void | Promise<void>
      onError?: (params: { error?: unknown; request: NextRequest }) => Response | Promise<Response>
    },
    captureServer: vi.fn(() => true),
  }
})
vi.mock('@workos-inc/authkit-nextjs', () => ({
  CallbackError,
  handleAuth: (options: typeof authkitOptions) => {
    authkitOptions.onSuccess = options.onSuccess
    authkitOptions.onError = options.onError
    return authkit
  },
}))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer }))

const joinInvitedProjects = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []))
vi.mock('@/lib/onboarding/invited-projects', () => ({ joinInvitedProjects }))
const setCookie = vi.hoisted(() => vi.fn())
vi.mock('next/headers', () => ({ cookies: async () => ({ set: setCookie }) }))

import { GET } from './route'

afterEach(() => {
  vi.restoreAllMocks()
  authkit.mockClear()
  captureServer.mockClear()
})

describe('/api/auth/callback', () => {
  it('sends a request with no code and no state to sign in, without an error (#724)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'debug').mockImplementation(() => undefined)

    const res = await GET(
      new NextRequest('https://app.piloti.at/api/auth/callback', {
        headers: { 'user-agent': 'meta-externalagent/1.1' },
      })
    )

    expect(res.status).toBe(307)
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe('/api/auth/signin')
    expect(authkit).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('hands a returning sign-in to AuthKit', async () => {
    await GET(new NextRequest('https://app.piloti.at/api/auth/callback?code=c&state=s'))
    expect(authkit).toHaveBeenCalledTimes(1)
  })

  it('hands a flow that came back with state but no code to AuthKit, which clears its PKCE cookie', async () => {
    await GET(new NextRequest('https://app.piloti.at/api/auth/callback?state=s&error=access_denied'))
    expect(authkit).toHaveBeenCalledTimes(1)
  })

  describe('user_signed_in (PostHog)', () => {

    it('carries no email, name or token', async () => {
      await authkitOptions.onSuccess?.({
        user: { id: 'user_1', createdAt: new Date(), email: 'a@b.at', firstName: 'Anna' },
        accessToken: 'jwt',
        refreshToken: 'refresh',
        organizationId: 'org_1',
      })

      expect(JSON.stringify(captureServer.mock.calls)).not.toMatch(/a@b\.at|Anna|jwt|refresh/)
    })
  })

  describe('a colleague who was invited to a project', () => {
    const signIn = async (organizationId?: string) => {
      setCookie.mockClear()
      await GET(new NextRequest('https://app.piloti.at/api/auth/callback?code=c&state=s'))
      await authkitOptions.onSuccess?.({ user: { id: 'user_1', createdAt: new Date() }, organizationId })
    }

    it('starts in the project that opened to them', async () => {
      joinInvitedProjects.mockResolvedValueOnce(['p1'])
      await signIn('org_1')
      expect(joinInvitedProjects).toHaveBeenCalledWith({ organizationId: 'org_1', userId: 'user_1' })
      expect(setCookie).toHaveBeenCalledWith('last_place', '/app/projects/p1/chat', { path: '/app', sameSite: 'lax' })
    })

    it('is signed in all the same when no project opened', async () => {
      await signIn('org_1')
      expect(setCookie).not.toHaveBeenCalled()
    })

    it('is signed in all the same when the projects could not be read', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      joinInvitedProjects.mockRejectedValueOnce(new Error('workos down'))
      await signIn('org_1')
      expect(setCookie).not.toHaveBeenCalled()
    })
  })

  describe('a sign-in that failed', () => {
    const failure = async (error: unknown): Promise<string | null> => {
      const response = await authkitOptions.onError?.({
        error,
        request: new NextRequest('https://app.piloti.at/api/auth/callback?code=c&state=s'),
      })
      const location = new URL(response?.headers.get('location') ?? '', 'https://app.piloti.at')
      expect(location.pathname).toBe('/auth/error')
      return location.searchParams.get('error')
    }

    it('sends a flow whose verifier is gone to our page, which offers Try Again', async () => {
      expect(await failure(new CallbackError('missing_pkce_cookie'))).toBe('SessionExpired')
    })

    it('keeps the generic answer for a failure the person cannot act on', async () => {
      expect(await failure(new CallbackError('missing_tokens'))).toBe('Default')
      expect(await failure(new Error('boom'))).toBe('Default')
    })
  })
})
