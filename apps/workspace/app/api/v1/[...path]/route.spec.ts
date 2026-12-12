/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue(null),
}))

vi.mock('@/lib/proxy/collection-authz', () => ({
  parseQueryContext: vi.fn(() => ({})),
  validateCollectionName: vi.fn().mockResolvedValue(null),
}))

vi.mock('@/lib/conversation-context', () => ({
  resolveConversationScope: vi.fn().mockResolvedValue({ shelves: [{ collection: 'base_corpus', shelf: 'base' }] }),
}))

vi.mock('@/lib/proxy/proxy-request', () => ({
  buildProxyUrl: vi.fn(() => 'http://aiq-api:8000/v1/data_sources'),
}))

import { GET } from './route'

const originalRequireAuth = process.env.REQUIRE_AUTH

describe('/api/v1/[...path] proxy — control-plane path blocking', () => {
  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', undefined)
    vi.restoreAllMocks()
  })

  afterEach(() => {
    if (originalRequireAuth === undefined) {
      vi.stubEnv('REQUIRE_AUTH', undefined)
    } else {
      vi.stubEnv('REQUIRE_AUTH', originalRequireAuth)
    }
  })

  it.each([
    ['GET', GET, ['admin', 'oib', 'sync']],
    ['GET', GET, ['collections']],
    ['GET', GET, ['collections', 's_x']],
    ['GET', GET, ['collections', 's_x', 'documents']],
    ['GET', GET, ['documents', 'job-1', 'status']],
    ['GET', GET, ['collections', 's_x', 'documents', 'plan.pdf', 'visual-details']],
  ])(
    '%s refuses %s with 404 and never forwards upstream',
    async (_method, handler, path) => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')

      const res = await handler(
        new Request(`https://grid.example/api/v1/${path.join('/')}`, { method: _method }),
        { params: Promise.resolve({ path }) }
      )

      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body).toEqual({ error: { code: 'NOT_FOUND', message: 'Not found' } })
      expect(fetchSpy).not.toHaveBeenCalled()
    }
  )
})
