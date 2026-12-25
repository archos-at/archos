/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AI_CATALOG_TYPE, SERVER_CARD_TYPE, aiCatalogResponse, buildServerCard, serverCardResponse } from './server-card'

const card = (headers: Record<string, string> = {}) => new Request('https://app.example.test/api/mcp/server-card', { headers })

beforeEach(() => {
  vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', 'auth.example.test')
  vi.stubEnv('MCP_RESOURCE_URL', 'https://app.example.test/api/mcp')
})
afterEach(() => vi.unstubAllEnvs())

describe('the server card', () => {
  it('says who the server is and where, within the limits of the card’s schema', async () => {
    const answer = serverCardResponse(card())
    const body = (await answer.json()) as Record<string, string>
    expect(answer.headers.get('content-type')).toBe(SERVER_CARD_TYPE)
    expect(body.name).toBe('test.example.app/mcp')
    expect(body.name).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/)
    expect(body.description.length).toBeLessThanOrEqual(100)
    expect(body.remotes).toEqual([{ type: 'streamable-http', url: 'https://app.example.test/api/mcp' }])
  })

  it('lets any origin read it, and answers an unchanged card with 304', async () => {
    const first = serverCardResponse(card())
    expect(first.headers.get('access-control-allow-origin')).toBe('*')
    expect(first.headers.get('access-control-expose-headers')).toBe('ETag')
    const again = serverCardResponse(card({ 'if-none-match': first.headers.get('etag')! }))
    expect(again.status).toBe(304)
    expect(await again.text()).toBe('')
  })

  it('is absent while nobody can sign in at the door', () => {
    vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', '')
    expect(buildServerCard()).toBeNull()
    expect(serverCardResponse(card()).status).toBe(503)
  })
})

describe('the catalog a client finds the doors by', () => {
  it('names the MCP card and the A2A card by the address each is served at', async () => {
    const answer = aiCatalogResponse(new Request('https://app.example.test/.well-known/ai-catalog.json'))
    expect(answer.headers.get('content-type')).toBe(AI_CATALOG_TYPE)
    const { entries } = (await answer.json()) as { entries: { identifier: string; type: string; url: string }[] }
    expect(entries.map(({ type, url }) => [type, url])).toEqual([
      [SERVER_CARD_TYPE, 'https://app.example.test/api/mcp/server-card'],
      ['application/a2a-agent-card+json', 'https://app.example.test/.well-known/agent-card.json'],
    ])
    expect(new Set(entries.map((entry) => entry.identifier)).size).toBe(2)
  })
})
