/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/backend-proxy', () => ({
  getBackendUrl: vi.fn().mockReturnValue('http://backend:8000'),
}))

import { UpstreamError } from '@/lib/api/errors'
import { getNormRegistry, verifyNormPointer } from './service'
import type { NormEntry, NormsFile } from './schemas'

const fetchMock = vi.fn()

const entry: NormEntry = {
  id: 'oib-rl2',
  title: 'OIB-Richtlinie 2',
  short: 'OIB-RL 2',
  rank: 'ordinance',
  federal_state: 'Wien',
  topics: ['Brandschutz'],
  relevance: 'hoch',
  application: 'LrKons',
  document_number: 'NOR1',
  source_url: '',
  citation_url: 'https://a',
  full_law_url: 'https://b',
  aliases: [],
  verified_at: '2026-01-01',
}

const registry: NormsFile = {
  version: 1,
  states: {},
  entries: [entry],
}

describe('norm registry service', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
    vi.stubEnv('ADMIN_TOKEN', 'admin-secret')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('getNormRegistry loads and validates the envelope with the admin token', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ version: 4, registry }), { status: 200 }),
    )

    const result = await getNormRegistry()

    expect(result.version).toBe(4)
    expect(result.registry.entries).toHaveLength(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/v1/admin/norms')
    expect((init?.headers as Record<string, string>)['X-Admin-Token']).toBe('admin-secret')
  })

  it('getNormRegistry throws UpstreamError on a non-OK response', async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 503 }))
    await expect(getNormRegistry()).rejects.toBeInstanceOf(UpstreamError)
  })

  it('getNormRegistry throws UpstreamError on an unexpected shape', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ nope: true }), { status: 200 }))
    await expect(getNormRegistry()).rejects.toBeInstanceOf(UpstreamError)
  })

  it('verifyNormPointer returns candidates', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ title: 'OIB-RL 2', document_number: 'NOR1', citation_url: 'https://a', full_law_url: 'https://b' }],
          verified_at: '2026-07-18',
        }),
        { status: 200 },
      ),
    )

    const result = await verifyNormPointer({ title_query: 'OIB 2', application: 'LrKons' })

    expect(result.candidates).toHaveLength(1)
    expect(result.verified_at).toBe('2026-07-18')
  })

  it('verifyNormPointer maps a 502 (RIS down) to UpstreamError', async () => {
    fetchMock.mockResolvedValue(new Response('bad gateway', { status: 502 }))
    await expect(verifyNormPointer({ title_query: 'x', application: 'LrKons' })).rejects.toBeInstanceOf(UpstreamError)
  })
})
