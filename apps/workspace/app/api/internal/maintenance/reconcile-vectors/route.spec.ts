/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

const reconcileMock = vi.fn()
vi.mock('@/lib/platform/vector-reconcile', () => ({
  reconcileOrphanedVectors: () => reconcileMock(),
}))

import { POST } from './route'

const REAL_TOKEN = 'a-real-secret-token'

const makeRequest = (token?: string) =>
  new Request('https://example.test/api/internal/maintenance/reconcile-vectors', {
    method: 'POST',
    headers: { ...(token ? { 'x-grid-internal-token': token } : {}) },
  })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('POST /api/internal/maintenance/reconcile-vectors', () => {
  it('refuses a wrong token before touching the store (403)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)

    const response = await POST(makeRequest('wrong-token'))

    expect(response.status).toBe(403)
    expect(reconcileMock).not.toHaveBeenCalled()
  })

  it('refuses a missing token (403)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)

    const response = await POST(makeRequest())

    expect(response.status).toBe(403)
    expect(reconcileMock).not.toHaveBeenCalled()
  })

  it('is disabled when no token is configured (503)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', '')

    const response = await POST(makeRequest(REAL_TOKEN))

    expect(response.status).toBe(503)
    expect(reconcileMock).not.toHaveBeenCalled()
  })

  it('refuses the well-known dev default token outside dev environments (503)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'grid-internal-dev-token')
    vi.stubEnv('APP_ENV', 'production')
    vi.stubEnv('NODE_ENV', 'production')

    const response = await POST(makeRequest('grid-internal-dev-token'))

    expect(response.status).toBe(503)
    expect(reconcileMock).not.toHaveBeenCalled()
  })

  it('a reconciler that throws is a 5xx, so the CronJob run fails rather than reporting success', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    reconcileMock.mockRejectedValueOnce(new Error('database unreachable'))

    const response = await POST(makeRequest(REAL_TOKEN))

    expect(response.status).toBeGreaterThanOrEqual(500)
  })
})
