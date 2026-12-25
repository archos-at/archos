import { afterEach, describe, expect, it, vi } from 'vitest'
import { outlivesTab, pageClient } from './page-client'

const PAGE = '11111111-1111-4111-8111-111111111111'

afterEach(() => vi.restoreAllMocks())

describe('what is sent while the tab closes', () => {
  it('outlives the tab as long as all of it together stays under what a browser finishes, counted in bytes', async () => {
    const answers: (() => void)[] = []
    const saved = () => Response.json({ saved: { id: PAGE, contentHash: 'h1', standing: 'typing', held: [], draftVersionId: null, editedAt: null, editedBy: null } })
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((done) => answers.push(() => done(saved()))))
    const umlauts = 'ü'.repeat(20_000)
    expect(outlivesTab('ü'.repeat(40_000))).toBe(false)

    const sent = [umlauts, umlauts].map((markdown) => pageClient.save(PAGE, markdown, 'h0', { leaving: true }))
    expect(fetched.mock.calls.map(([, init]) => init?.keepalive)).toEqual([true, false])
    answers.forEach((answer) => answer())
    await Promise.all(sent)
    expect(outlivesTab(umlauts)).toBe(true)
  })
})
