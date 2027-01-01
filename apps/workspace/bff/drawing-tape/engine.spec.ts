// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'

const agentHostFetch = vi.fn()
vi.mock('@/lib/agent-host-fetch', () => ({ agentHostFetch: (...args: unknown[]) => agentHostFetch(...args) }))
vi.mock('@/lib/backend-url', () => ({ getBackendUrl: () => 'http://backend' }))
vi.mock('@/lib/internal-auth', () => ({
  InternalServiceUnavailableError: class extends Error {},
  internalServiceHeaders: () => ({ 'x-internal': 'test' }),
}))
vi.mock('@/lib/turns/signed-envelope', () => ({ signedEnvelopeHeaders: async () => ({}) }))

import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { askTapeEngine } from './engine'

const PATH = '/v1/sheet/snap-targets'
const SCHEMA = z.object({ lines: z.array(z.object({ x: z.number().max(1) })) })
const ask = () => askTapeEngine({} as AuthorizedSession, { id: 'doc_1' } as Document, PATH, {}, SCHEMA)

describe('a measuring service that fails names what failed', () => {
  beforeEach(() => {
    agentHostFetch.mockReset()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test')
  })

  test('the network code when it is not reached', async () => {
    agentHostFetch.mockRejectedValue(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }))
    await expect(ask()).rejects.toMatchObject({ details: { operation: PATH, code: 'ECONNREFUSED' } })
  })

  test('the status when it refuses', async () => {
    agentHostFetch.mockResolvedValue(new Response('no', { status: 500 }))
    await expect(ask()).rejects.toMatchObject({ details: { operation: PATH, code: 'HTTP_500' } })
  })

  test('the field that does not fit, the same for every place in a list', async () => {
    for (const lines of [[{ x: 2 }], [{ x: 0 }, { x: 2 }]]) {
      agentHostFetch.mockResolvedValue(Response.json({ lines }))
      await expect(ask()).rejects.toMatchObject({ details: { operation: PATH, code: 'unreadable:lines.x' } })
    }
    agentHostFetch.mockResolvedValue(new Response('<html>'))
    await expect(ask()).rejects.toMatchObject({ details: { operation: PATH, code: 'unreadable:body' } })
  })
})
