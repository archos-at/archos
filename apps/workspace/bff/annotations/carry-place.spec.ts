/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend' }))
vi.mock('@/lib/documents/revision-compare-service', () => ({ postToBackend: vi.fn() }))

import { postToBackend } from '@/lib/documents/revision-compare-service'
import { landingOf, placeOnReplacement } from './carry-place'

const OLDER = { id: 'doc_b', filename: 'B.pdf', collectionName: 'c' } as never
const NEWER = { id: 'doc_c', filename: 'C.pdf', collectionName: 'c' } as never
const MARK = { id: 'ann_b', page: 1, x: 0.1, y: 0.2, w: 0.05, h: 0.05, body: 'Door too narrow' } as never
const reply = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response

describe('where a carried mark lands', () => {
  it('takes the box the recheck found, and the centre of it for a pin', () => {
    const placed = { page: 2, x: 0.3, y: 0.4, w: 0.1, h: 0.2 }
    expect(landingOf({ w: 0.05, h: 0.05 }, placed)).toEqual(placed)
    expect(landingOf({ w: null, h: null }, placed)).toEqual({ page: 2, x: 0.35, y: 0.5, w: null, h: null })
  })

  it('asks for the one mark and answers its new place', async () => {
    const placed = { page: 1, x: 0.15, y: 0.2, w: 0.05, h: 0.05 }
    vi.mocked(postToBackend).mockResolvedValueOnce(
      reply({ marks: [{ id: 'ann_b', placed, changed: false, verdict: 'still', sure: null, method: 'geometry', reason: null }], withheld: false })
    )

    expect(await placeOnReplacement({} as never, OLDER, NEWER, MARK)).toEqual(placed)
    const [, url, body] = vi.mocked(postToBackend).mock.calls[0]
    expect(url).toBe('http://backend/v1/collections/c/revision-recheck')
    expect(body).toMatchObject({ older_id: 'doc_b', newer_id: 'doc_c', marks: [{ id: 'ann_b', text: 'Door too narrow' }] })
  })

  it('keeps the old place when the recheck refuses, fails or found nothing', async () => {
    vi.mocked(postToBackend).mockResolvedValueOnce(reply(null, false))
    expect(await placeOnReplacement({} as never, OLDER, NEWER, MARK)).toBeNull()
    vi.mocked(postToBackend).mockRejectedValueOnce(new Error('down'))
    expect(await placeOnReplacement({} as never, OLDER, NEWER, MARK)).toBeNull()
    vi.mocked(postToBackend).mockResolvedValueOnce(
      reply({ marks: [{ id: 'ann_b', placed: null, changed: false, verdict: null, sure: null, method: 'geometry', reason: 'not_aligned' }], withheld: false })
    )
    expect(await placeOnReplacement({} as never, OLDER, NEWER, MARK)).toBeNull()
  })
})
