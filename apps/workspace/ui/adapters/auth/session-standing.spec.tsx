import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { SessionStanding } from './session-standing'
import { useAuth } from './use-auth'

const anna = { id: 'u-1', firstName: 'Anna', lastName: 'Berger', email: 'anna@example.test' }
const kit = vi.hoisted(() => ({
  user: null as null | { id: string; firstName: string; lastName: string; email: string },
  token: undefined as string | undefined,
  tokenError: null as null | Error,
  getAuth: vi.fn(async () => {}),
  getAccessToken: vi.fn(async () => undefined),
}))
vi.mock('@workos-inc/authkit-nextjs/components', () => ({
  useAuth: () => ({ user: kit.user, loading: false, organizationId: 'org-1', getAuth: kit.getAuth, signOut: vi.fn() }),
  useAccessToken: () => ({ accessToken: kit.token, loading: false, error: kit.tokenError, getAccessToken: kit.getAccessToken }),
}))
vi.mock('@/shared/context', () => ({ useAppConfig: () => ({ authRequired: true }) }))
vi.mock('@/lib/analytics/posthog', () => ({ resetPosthog: vi.fn() }))
vi.mock('@/lib/push/browser', () => ({ forgetThisDevice: vi.fn() }))
vi.mock('@/lib/push/client', () => ({ pushClient: {} }))

const server = vi.fn(async () => new Response(null, { status: 503 }))
let seen: ReturnType<typeof useAuth>
function Reader(): null {
  seen = useAuth()
  return null
}
const page = () => <SessionStanding><Reader /></SessionStanding>
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

describe('a session that could not be fetched', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', server)
    server.mockReset().mockImplementation(async () => new Response(null, { status: 503 }))
    kit.getAuth.mockReset().mockResolvedValue(undefined)
    kit.getAccessToken.mockReset().mockResolvedValue(undefined)
    Object.assign(kit, { user: null, token: undefined, tokenError: null })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('stays unsettled while the server is away, asks with a growing pause, and brings the person back without a reload', async () => {
    const { rerender } = render(page())
    await pass(0)
    expect(server).toHaveBeenCalledTimes(1)
    await pass(1_000)
    expect(server).toHaveBeenCalledTimes(2)
    await pass(1_000)
    expect(server).toHaveBeenCalledTimes(2)
    await pass(1_000)
    expect(server).toHaveBeenCalledTimes(3)
    expect(seen).toMatchObject({ isAuthenticated: false, isLoading: true, absence: null })
    expect(kit.getAuth).not.toHaveBeenCalled()

    server.mockImplementation(async () => Response.json({ userId: 'u-1', organizationId: 'org-1' }))
    await pass(4_000)
    expect(kit.getAuth).toHaveBeenCalledTimes(1)
    Object.assign(kit, { user: anna, token: 'token' })
    rerender(page())
    expect(seen).toMatchObject({ isAuthenticated: true, isLoading: false })
    const asked = server.mock.calls.length
    await pass(120_000)
    expect(server).toHaveBeenCalledTimes(asked)
  })

  test('asks at once when the person returns to the window', async () => {
    render(page())
    await pass(7_100)
    const asked = server.mock.calls.length
    act(() => void window.dispatchEvent(new Event('focus')))
    await pass(0)
    expect(server).toHaveBeenCalledTimes(asked + 1)
  })

  test('asks only for the token when the person is known and the token is what failed', async () => {
    Object.assign(kit, { user: anna, tokenError: new Error('refresh failed') })
    server.mockImplementation(async () => Response.json({ userId: 'u-1', organizationId: 'org-1' }))
    render(page())
    await pass(0)
    expect(kit.getAccessToken).toHaveBeenCalledTimes(1)
    expect(kit.getAuth).not.toHaveBeenCalled()
    expect(seen).toMatchObject({ isLoading: true, absence: null })
  })

  test.each([
    [401, 'signed-out'],
    [403, 'without-organization'],
  ])('is settled once the server refuses with %i, and stops asking', async (status, absence) => {
    server.mockImplementation(async () => new Response(null, { status }))
    render(page())
    await pass(0)
    expect(seen).toMatchObject({ isAuthenticated: false, isLoading: false, absence })
    await pass(120_000)
    expect(server).toHaveBeenCalledTimes(1)
  })
})
