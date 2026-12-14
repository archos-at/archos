/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getIngestAllowance = vi.fn()
vi.mock('@/lib/budgets/ingest-allowance', () => ({
  getIngestAllowance: (organizationId: string) => getIngestAllowance(organizationId),
}))

vi.mock('@/lib/db/tenant-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
}))

import { GET } from './route'
import { withTenant } from '@/lib/db/tenant-context'

const request = (query: string, token: string | null = 'test-token'): Request =>
  new Request(`http://localhost/api/internal/ingest-allowance${query}`, {
    headers: token ? { 'x-internal-token': token } : {},
  })

describe('GET /api/internal/ingest-allowance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
  })

  it('refuses a caller without the internal token', async () => {
    expect((await GET(request('?organizationId=org_1', null))).status).toBe(403)
    expect((await GET(request('?organizationId=org_1', 'wrong'))).status).toBe(403)
    expect(getIngestAllowance).not.toHaveBeenCalled()
  })

  it("answers whether the office's ingest allowance is spent, read as that office", async () => {
    getIngestAllowance.mockResolvedValueOnce({ spent: true, remaining: 0 })
    const response = await GET(request('?organizationId=org_spent'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ spent: true })
    expect(getIngestAllowance).toHaveBeenCalledWith('org_spent')
    expect(withTenant).toHaveBeenCalledWith({ organizationId: 'org_spent' }, expect.any(Function))
  })

  it('answers an error when the allowance cannot be read, so the file service can tell it from an answer', async () => {
    getIngestAllowance.mockRejectedValueOnce(new Error('database down'))
    expect((await GET(request('?organizationId=org_1'))).status).toBe(500)
  })

  it('refuses an organization id that is not one', async () => {
    expect((await GET(request('?organizationId=../etc'))).status).toBe(400)
    expect(getIngestAllowance).not.toHaveBeenCalled()
  })
})
