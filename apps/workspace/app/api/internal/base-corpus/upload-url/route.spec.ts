/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

import { POST } from './route'

const request = (body: unknown, token: string | null = 'test-token'): Request =>
  new Request('http://localhost/api/internal/base-corpus/upload-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-grid-internal-token': token } : {}) },
    body: JSON.stringify(body),
  })

describe('POST /api/internal/base-corpus/upload-url', () => {
  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
  })

  it('rejects when the token is missing or wrong', async () => {
    expect((await POST(request({ fileName: 'x.pdf' }, null))).status).toBe(403)
    expect((await POST(request({ fileName: 'x.pdf' }, 'wrong'))).status).toBe(403)
  })

  it('fails closed when the token is unconfigured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', undefined)
    expect((await POST(request({ fileName: 'x.pdf' }))).status).toBe(503)
  })

  it('answers that it is not built, instead of handing out a link to a store nothing reads', async () => {
    const res = await POST(request({ fileName: 'OIB-RL 2.pdf' }))
    expect(res.status).toBe(501)
    expect(await res.json()).toMatchObject({ code: 'NOT_BUILT' })
  })
})
