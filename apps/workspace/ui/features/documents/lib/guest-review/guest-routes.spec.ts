/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { guestRoute, installGuestFetch } from './guest-routes'

const ORIGIN = 'https://app.archos.test'
const DOC = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'
const OTHER = '11111111-2222-4333-8444-555555555555'
const ITEM = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b'

const route = (method: string, path: string) => guestRoute(method, path, DOC, ORIGIN)

describe('the guest table in front of fetch', () => {
  it('sends the review page’s office calls for the one sheet to the guest API', () => {
    expect(route('GET', `/api/documents/${DOC}/annotations`)).toEqual({ kind: 'guest', path: '/api/guest/review/items' })
    expect(route('POST', `/api/documents/${DOC}/annotations`)).toEqual({ kind: 'guest', path: '/api/guest/review/items' })
    expect(route('POST', `/api/documents/${DOC}/annotations/note`)).toEqual({ kind: 'guest', path: '/api/guest/review/items/note' })
    expect(route('PATCH', `/api/documents/${DOC}/annotations/${ITEM}`)).toEqual({ kind: 'guest', path: `/api/guest/review/items/${ITEM}` })
    expect(route('POST', `/api/documents/${DOC}/annotations/${ITEM}/replies`)).toEqual({
      kind: 'guest',
      path: `/api/guest/review/items/${ITEM}/replies`,
    })
    expect(route('POST', `/api/documents/${DOC}/annotations/photos`)).toEqual({ kind: 'guest', path: '/api/guest/review/photos' })
    expect(route('DELETE', `/api/documents/${DOC}/annotations/photos/${ITEM}`)).toEqual({
      kind: 'guest',
      path: `/api/guest/review/photos/${ITEM}`,
    })
    expect(route('GET', `/api/documents/${DOC}/review`)).toEqual({ kind: 'guest', path: '/api/guest/review' })
    expect(route('POST', `/api/documents/${DOC}/review/visit`)).toEqual({ kind: 'guest', path: '/api/guest/review/visit' })
    expect(route('POST', `/api/documents/${DOC}/review/response`)).toEqual({ kind: 'guest', path: '/api/guest/review/response' })
    expect(route('GET', `${ORIGIN}/api/documents/${DOC}/file`)).toEqual({ kind: 'guest', path: '/api/guest/review/file' })
  })

  it('answers everything else of the API in the browser: other sheets, chat, search, the inbox, deleting', () => {
    for (const [method, path] of [
      ['GET', `/api/documents/${OTHER}/annotations`],
      ['GET', `/api/documents/${OTHER}/file`],
      ['GET', `/api/documents/${DOC}0/annotations`],
      ['GET', `/api/documents/${DOC}`],
      ['DELETE', `/api/documents/${DOC}/annotations/${ITEM}`],
      ['DELETE', `/api/documents/${DOC}/annotations/${ITEM}/replies/${ITEM}`],
      ['POST', `/api/documents/${DOC}/annotations/send`],
      ['PATCH', `/api/documents/${DOC}/review`],
      ['POST', '/api/conversations'],
      ['POST', '/api/search'],
      ['GET', '/api/inbox'],
      ['GET', `/api/projects/${OTHER}/sheets`],
      ['GET', `/api/documents/${DOC}/annotations/../../${OTHER}/file`],
    ]) {
      expect(route(method, path), `${method} ${path}`).toEqual({ kind: 'refuse' })
    }
  })

  it('lets the guest page’s own calls and the page’s assets through, and leaves other origins alone', () => {
    expect(route('GET', '/api/guest/session')).toEqual({ kind: 'pass' })
    expect(route('GET', '/pdfjs/pdf.worker.min.mjs')).toEqual({ kind: 'pass' })
    expect(route('GET', 'https://elsewhere.test/api/documents')).toEqual({ kind: 'pass' })
  })

  it('stands in front of fetch while installed, and steps away after', async () => {
    const sent: string[] = []
    const host = {
      fetch: vi.fn(async (input: RequestInfo | URL) => {
        sent.push(String(input))
        return new Response('{}')
      }) as unknown as typeof fetch,
      location: { origin: ORIGIN },
    }
    const original = host.fetch
    const restore = installGuestFetch(DOC, host)
    await host.fetch(`/api/documents/${DOC}/review`)
    const refused = await host.fetch('/api/conversations', { method: 'POST' })
    expect(refused.status).toBe(404)
    expect(sent).toEqual(['/api/guest/review'])
    restore()
    expect(host.fetch).toBe(original)
  })
})
