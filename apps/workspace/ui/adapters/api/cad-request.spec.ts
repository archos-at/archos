import { afterEach, describe, expect, it, vi } from 'vitest'
import { cadJson, cadPathOf, cadRequest } from './cad-request'

const answering = (response: Response) => {
  const sent = vi.fn((..._: Parameters<typeof fetch>) => Promise.resolve(response))
  vi.stubGlobal('fetch', sent)
  return sent
}

afterEach(() => vi.unstubAllGlobals())

describe('a request about the CAD connection', () => {
  it('sends a body as JSON, and nothing where there is none', async () => {
    const sent = answering(Response.json({ on: true }))
    expect(await cadJson('/x', { method: 'PUT', body: { on: true } })).toEqual({ on: true })
    expect(sent.mock.calls[0][1]).toMatchObject({ method: 'PUT', body: '{"on":true}', headers: { 'Content-Type': 'application/json' } })
    await cadRequest('/x', { method: 'DELETE' })
    expect(sent.mock.calls[1][1]).not.toHaveProperty('body')
  })

  it('says why it was refused, also when the answer is no JSON', async () => {
    answering(Response.json({ details: { reason: 'drift', guid: 'A' } }, { status: 409 }))
    await expect(cadRequest('/x')).rejects.toMatchObject({ status: 409, reason: 'drift', details: { guid: 'A' } })
    answering(new Response('<html>', { status: 502 }))
    await expect(cadRequest('/x')).rejects.toMatchObject({ status: 502, reason: null })
  })

  it('names a project in the path as it is', () => expect(cadPathOf('a/b')).toBe('/api/projects/a%2Fb/cad'))
})
