/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

import { DELETE } from './route'

const call = (fileName: string, token: string | null = 'test-token'): Promise<Response> =>
  DELETE(
    new Request('http://localhost/api/internal/base-corpus/x.pdf', {
      method: 'DELETE',
      headers: token ? { 'x-grid-internal-token': token } : {},
    }),
    { params: Promise.resolve({ fileName }) },
  )

describe('DELETE /api/internal/base-corpus/[fileName]', () => {
  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
  })

  it('rejects when the token is missing or wrong', async () => {
    expect((await call('x.pdf', null)).status).toBe(403)
    expect((await call('x.pdf', 'wrong')).status).toBe(403)
  })

  it('fails closed when the token is unconfigured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', undefined)
    expect((await call('x.pdf')).status).toBe(503)
  })

  it('answers that it is not built, instead of reporting a delete that did not happen', async () => {
    const res = await call('OIB-RL 2.pdf')
    expect(res.status).toBe(501)
    expect(await res.json()).toMatchObject({ code: 'NOT_BUILT' })
  })
})
