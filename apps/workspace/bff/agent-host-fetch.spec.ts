/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentHostFetch } from './agent-host-fetch'

const fetchMock = vi.fn(async () => new Response())

const sent = async (url: string, init?: RequestInit): Promise<unknown> => {
  vi.stubGlobal('fetch', fetchMock)
  await agentHostFetch(url, init)
  return fetchMock.mock.lastCall
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('agentHostFetch', () => {
  it('adds the service token beside the headers of the call', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'secret')

    expect(await sent('http://aiq-api:8000/v1/x', { method: 'POST', headers: { 'x-organization-id': 'o1' } })).toEqual([
      'http://aiq-api:8000/v1/x',
      { method: 'POST', headers: { 'x-internal-token': 'secret', 'x-organization-id': 'o1' } },
    ])
  })

  it('keeps the token home where there is none or the address is not safe for it', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    expect(await sent('http://aiq-api:8000/v1/x')).toEqual(['http://aiq-api:8000/v1/x', {}])
    vi.stubEnv('INTERNAL_API_TOKEN', 'secret')
    expect(await sent('http://agent.example.com/v1/x')).toEqual(['http://agent.example.com/v1/x', {}])
  })
})
