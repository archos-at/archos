import { describe, expect, it, vi } from 'vitest'
import { json, request, RequestError, type JsonFetch } from './json-client'

const answering = (status: number, body: string | null) => vi.fn<JsonFetch>(async () => new Response(body, { status }))
const unread = (value: unknown) => value

describe('request', () => {
  it('sends a payload as JSON and answers what the parser makes of the body', async () => {
    const run = answering(200, '{"id":"p1"}')

    expect(await request(run, '/api/projects', json('POST', { name: 'Haus B' }), (value) => (value as { id: string }).id)).toBe('p1')

    expect(run.mock.calls).toEqual([
      ['/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Haus B"}' }],
    ])
  })

  it('hands the parser null for a success without a body', async () => {
    expect(await request(answering(204, null), '/api/projects/p1', { method: 'DELETE' }, unread)).toBeNull()
  })

  it('throws what the refusal says: status, code, reason and sentence', async () => {
    const run = answering(409, '{"error":"Keep one admin.","code":"CONFLICT","details":{"reason":"last-admin"}}')

    const refused = request(run, '/api/projects/p1/members', json('POST', {}), unread)

    await expect(refused).rejects.toBeInstanceOf(RequestError)
    await expect(refused).rejects.toMatchObject({ status: 409, code: 'CONFLICT', reason: 'last-admin', message: 'Keep one admin.' })
  })

  it('still throws the status when the refusal is not ours to read', async () => {
    await expect(request(answering(502, '<html>'), '/api/geocode', { method: 'GET' }, unread)).rejects.toMatchObject({
      status: 502,
      code: 'UNKNOWN',
      reason: null,
      message: 'Request failed with 502',
    })
  })
})
