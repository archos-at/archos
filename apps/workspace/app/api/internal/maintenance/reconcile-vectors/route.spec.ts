/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

const reconcileMock = vi.fn()
vi.mock('@/lib/platform/vector-reconcile', () => ({
  reconcileDeclarations: () => reconcileMock(),
}))

import { POST } from './route'

const REAL_TOKEN = 'a-real-secret-token'

const makeRequest = (token?: string) =>
  new Request('https://example.test/api/internal/maintenance/reconcile-vectors', {
    method: 'POST',
    headers: { ...(token ? { 'x-internal-token': token } : {}) },
  })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('POST /api/internal/maintenance/reconcile-vectors', () => {
  it('a reconciler that throws is a 5xx, so the CronJob run fails rather than reporting success', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    reconcileMock.mockRejectedValueOnce(new Error('database unreachable'))

    const response = await POST(makeRequest(REAL_TOKEN))

    expect(response.status).toBeGreaterThanOrEqual(500)
  })
})
