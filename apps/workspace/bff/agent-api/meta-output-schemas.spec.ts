/**
 * @vitest-environment node
 */

import { webcrypto } from 'node:crypto'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fromJsonSchema } from '@modelcontextprotocol/server'
import { MAX_RESULT_CHARS } from './discovery'
import { buildMcpServer } from './mcp-server'
import { META_OUTPUT_SCHEMAS } from './meta-output-schemas'
import { visibleBackendOperations, visibleOperations } from './policy'
import type { AgentPrincipal } from './principal'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const principal: AgentPrincipal = { actor: 'external_agent', clientId: 'c', scopes: ['documents:sensitive'], session }

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})
afterEach(() => vi.unstubAllEnvs())

type Rpc = {
  result?: {
    tools?: { name: string; icons?: { src: string; theme?: string }[]; outputSchema?: { type: string } }[]
    prompts?: { icons: { theme?: string }[] }[]
    resources?: { icons: { theme?: string }[] }[]
    serverInfo?: unknown
    isError?: boolean
    content?: { text: string }[]
    structuredContent?: unknown
  }
  error?: { message: string }
}

async function rpc(method: string, params: Record<string, unknown> = {}, mode: 'search' | 'tools' = 'search'): Promise<Rpc> {
  const handler = createMcpHandler(() => buildMcpServer(principal, mode), { responseMode: 'json' })
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  )
  const raw = await response.text()
  const data = raw.split('\n').find((line) => line.startsWith('data:'))
  return JSON.parse(data ? data.slice(5) : raw) as Rpc
}

const call = (name: string, args: Record<string, unknown>) => rpc('tools/call', { name, arguments: args })

describe('output schemas of the meta-tools', () => {
  it('answers a search with structuredContent that validates', async () => {
    const { result } = await call('search-operations', { query: 'project' })
    expect(result?.isError).toBeFalsy()
    const structured = result?.structuredContent as { total: number; operations: { name: string }[]; next: string }
    expect(structured.operations.length).toBeGreaterThan(0)
    const check = await fromJsonSchema(META_OUTPUT_SCHEMAS['search-operations'] as never)['~standard'].validate(structured)
    expect('issues' in check && check.issues).toBeFalsy()
  })

  it('answers an empty search with the same shape', async () => {
    const { result } = await call('search-operations', { query: 'zzzzqqqq' })
    expect(result?.isError).toBeFalsy()
    expect(result?.structuredContent).toMatchObject({ total: 0, operations: [] })
  })

  it('answers a describe, for a catalog operation and an agent read tool, and a report', async () => {
    for (const name of ['project-list', 'knowledge-search']) {
      const { result } = await call('describe-operation', { name })
      expect(result?.isError).toBeFalsy()
      expect(result?.structuredContent).toMatchObject({ name, sensitivity: null })
    }
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    const { result } = await call('report-missing-operation', { description: 'Plot a drawing.' })
    expect(result?.structuredContent).toEqual({ status: 'recorded' })
  })

  it('never reaches the cap that drops structuredContent', async () => {
    const hits = (await call('search-operations', { query: '', limit: 50 })).result?.content as { text: string }[]
    expect(hits[0].text.length).toBeLessThan(MAX_RESULT_CHARS / 2)
    const names = [...visibleOperations(principal), ...visibleBackendOperations(principal)].map((op) => op.name)
    let largest = 0
    for (const name of names) {
      const { result } = await call('describe-operation', { name })
      expect(result?.isError, name).toBeFalsy()
      expect(result?.structuredContent, name).toBeDefined()
      largest = Math.max(largest, (result?.content as { text: string }[])[0].text.length)
    }
    expect(largest).toBeLessThan(MAX_RESULT_CHARS / 2)
  })
})
