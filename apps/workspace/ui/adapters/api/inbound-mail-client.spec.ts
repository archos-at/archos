// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from './api-error'
import { fileInboundMails, KEEPALIVE_BODY_LIMIT } from './inbound-mail-client'

afterEach(() => vi.unstubAllGlobals())

describe('the inbound mail client', () => {
  it('posts a decision as JSON and surfaces the refusal’s code', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ error: 'changed', code: 'CONFLICT', details: { reason: 'stale' } }), { status: 409 }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const error = await fileInboundMails('p1', { mails: [] }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiRequestError)
    expect(error).toMatchObject({ status: 409, reason: 'stale', message: 'changed' })
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p1/inbound-mails/file', expect.objectContaining({ method: 'POST', body: '{"mails":[]}' }))
  })

  it('sends a filing on page exit with keepalive, and a body past the browser limit as an ordinary request', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ mails: [] })))
    vi.stubGlobal('fetch', fetchMock)
    await fileInboundMails('p1', { mails: [] }, { keepalive: true })
    expect(fetchMock).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ keepalive: true }))
    const large = { mails: [{ mailId: 'm', parts: [{ name: 'x'.repeat(KEEPALIVE_BODY_LIMIT) }] }] } as unknown as Parameters<typeof fileInboundMails>[1]
    await fileInboundMails('p1', large, { keepalive: true })
    expect(fetchMock).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ keepalive: false }))
  })

  it('keeps what a refusal names, so a name stop can say its terms', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'stopped', details: { reason: 'name_stop', partId: 'x', terms: ['Honorar'] } }), { status: 409 })),
    )
    const error = await fileInboundMails('p1', { mails: [] }).catch((caught: unknown) => caught)
    expect(error).toMatchObject({ reason: 'name_stop', details: { reason: 'name_stop', partId: 'x', terms: ['Honorar'] } })
  })
})
