// @vitest-environment node
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import type { UserSession } from '@/lib/auth/types'

const LANDING_URL = 'https://dev.piloti.at'

const redirect = vi.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})
const getUserSession = vi.fn<() => Promise<UserSession | null>>()

vi.mock('next/navigation', () => ({ redirect: (url: string) => redirect(url) }))
vi.mock('@/lib/auth/session', () => ({ getUserSession: () => getUserSession() }))

vi.mock('@workos-inc/authkit-nextjs', () => ({
  getSignInUrl: async () => {
    throw new Error('page must not call getSignInUrl during render')
  },
}))

const { default: HomePage } = await import('./page')

const session: UserSession = {
  userId: 'user_1',
  email: 'planer@example.at',
  name: 'Test Planer',
  accessToken: 'token',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}

const visit = async (): Promise<string> => {
  try {
    await HomePage()
  } catch (error) {
    const message = (error as Error).message
    if (message.startsWith('NEXT_REDIRECT:')) return message.slice('NEXT_REDIRECT:'.length)
    throw error
  }
  throw new Error('HomePage returned without redirecting')
}


describe('HomePage redirect', () => {
  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    vi.stubEnv('LANDING_URL', LANDING_URL)
    redirect.mockClear()
    getUserSession.mockReset()
    getUserSession.mockResolvedValue(null)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  test('sends a logged-out visitor to the sign-in route, never off this origin', async () => {
    expect(await visit()).toBe('/api/auth/signin')
  })

  test('sends a signed-in visitor to the workspace', async () => {
    getUserSession.mockResolvedValue(session)

    expect(await visit()).toBe('/app')
  })

  test('skips auth entirely when REQUIRE_AUTH is off', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'false')

    expect(await visit()).toBe('/app')
    expect(getUserSession).not.toHaveBeenCalled()
  })
})
