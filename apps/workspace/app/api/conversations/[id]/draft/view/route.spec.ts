/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/lib/api/errors'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    role: 'member',
    permissions: [],
  }),
}))

const requireResourceAccessMock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: requireResourceAccessMock }))

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))

import { GET } from './route'

const fetchMock = vi.fn()

const rawAnswer = (text: string) =>
  new Response(new TextEncoder().encode(text), { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })

const get = (query: string, headers: Record<string, string> = { 'Sec-Fetch-Dest': 'iframe' }) =>
  GET(new Request(`https://grid.example/api/conversations/conv-1/draft/view${query}`, { headers }), {
    params: Promise.resolve({ id: 'conv-1' }),
  })

describe('GET /api/conversations/[id]/draft/view', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubGlobal('fetch', fetchMock)
    requireResourceAccessMock.mockResolvedValue({ role: 'viewer' })
    fetchMock.mockResolvedValue(rawAnswer('<h1>Ansicht</h1><script>window.x=1</script>'))
  })

  it('answers an HTML draft as a sandboxed agent view', async () => {
    const res = await get('?path=%2Fdrafts%2Fansicht.html')
    const policy = res.headers.get('content-security-policy') ?? ''

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(policy.startsWith('sandbox allow-scripts')).toBe(true)
    expect(policy).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/)
    expect(policy).toContain("connect-src 'none'")
    expect(policy).toContain("script-src 'unsafe-inline'")
    expect(await res.text()).toContain('window.x=1')
    expect(requireResourceAccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_1' }),
      'conversation',
      'conv-1',
      'viewer',
    )
  })

  it.each<Record<string, string>>([{}, { 'Sec-Fetch-Dest': 'document' }])('refuses a top-level navigation (%j) before any read', async (headers) => {
    const res = await get('?path=%2Fdrafts%2Fa.html', headers)
    expect(res.status).toBe(403)
    expect(await res.text()).toContain('FRAME_ONLY')
    expect(requireResourceAccessMock).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers 415 for a draft that is not HTML', async () => {
    const res = await get('?path=%2Fdrafts%2Fa.xlsx')
    expect(res.status).toBe(415)
  })

  it('answers 404 when the reader may not see the conversation', async () => {
    requireResourceAccessMock.mockRejectedValue(new NotFoundError())
    const res = await get('?path=%2Fdrafts%2Fa.html')
    expect(res.status).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects a missing path with 400', async () => {
    expect((await get('')).status).toBe(400)
    expect(requireResourceAccessMock).not.toHaveBeenCalled()
  })
})
