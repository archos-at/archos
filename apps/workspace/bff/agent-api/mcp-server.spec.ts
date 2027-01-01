/**
 * @vitest-environment node
 */

import { webcrypto } from 'node:crypto'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { findDoorOperation } from './catalog'
import { CODE_MODE_FIRST, MCP_INSTRUCTIONS, OFFICE_SERVER_INSTRUCTION, buildMcpServer, createAgentDoorHandler, listedAnnotations } from './mcp-server'
import { capabilityLines } from './door/capability-list'
import { annotationsOf } from './operation'
import type { AgentPrincipal } from './principal'
import { APP_TOOLS, APP_VIEWS } from './catalog/app-views'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'

const principal: AgentPrincipal = {
  actor: 'external_agent',
  credential: 'person',
  clientId: 'c',
  scopes: ['documents:sensitive'],
  session: {
    userId: 'user_1',
    email: 'a@example.test',
    name: null,
    accessToken: '',
    organizationId: 'org_1',
    organizationMembershipId: 'om_1',
    role: 'admin',
    permissions: [],
    featureFlags: null,
  },
}

const everyFlag: AgentPrincipal = { ...principal, session: { ...principal.session, featureFlags: [...REGISTRY_FLAG_SLUGS] } }

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

type ListedTool = { name: string; inputSchema: unknown; annotations?: Record<string, unknown>; _meta?: Record<string, unknown> }

function legacyRequest(body: unknown, accept: string): Request {
  return new Request('https://app.example.test/api/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept, 'mcp-protocol-version': '2025-11-25' },
    body: JSON.stringify(body),
  })
}

const authInfo = { token: '', clientId: 'c', scopes: [], extra: { principal } }

afterEach(() => {
  vi.unstubAllEnvs()
})

async function listTools(who: AgentPrincipal = principal): Promise<ListedTool[]> {
  const handler = createMcpHandler(() => buildMcpServer(who), { responseMode: 'json' })
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    }),
  )
  const raw = await response.text()
  const data = raw.split('\n').find((line) => line.startsWith('data:'))
  return (JSON.parse(data ? data.slice(5) : raw) as { result: { tools: ListedTool[] } }).result.tools
}

describe('the tools a client lists', () => {
  it('give no tool a top-level oneOf, anyOf or allOf, which the Anthropic API refuses for the whole request', async () => {
    const tools = await listTools(everyFlag)
    const combined = tools.filter((tool) => ['oneOf', 'anyOf', 'allOf'].some((key) => key in (tool.inputSchema as object)))
    expect(combined.map((tool) => tool.name)).toEqual([])
  })
})

describe('search mode', () => {
  it('stays four meta-tools however large the catalog grows, beside what the views draw and their buttons', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    expect((await listTools(everyFlag)).map((tool) => tool.name)).toEqual([
      'search-operations',
      'describe-operation',
      'read-operation',
      'change-operation',
      'delete-operation',
      'report-missing-operation',
      'ask-person',
      ...APP_VIEWS.flatMap((view) => view.drawsResultOf),
      ...APP_TOOLS.map((tool) => tool.name),
    ])
  })
})

describe('work of more than one call', () => {
  const search = async () => {
    const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search-operations', arguments: { query: 'list projects' } } }
    const response = await createAgentDoorHandler(() => undefined).fetch(legacyRequest(call, 'application/json'), { authInfo })
    return JSON.stringify(await response.json())
  }

  it('is sent to a script, which a client that loads tools on demand holds from the start', async () => {
    vi.stubEnv('CODE_RUNNER_URL', 'https://runner.example.test')
    const scriptRun = (await listTools()).find((tool) => tool.name === 'script-run')
    expect(scriptRun?._meta).toMatchObject({ 'anthropic/alwaysLoad': true })
    expect(await search()).toContain('script-run to also change')
  })

  it('is not sent to a script where none can run', async () => {
    vi.stubEnv('CODE_RUNNER_URL', '')
    expect(await search()).not.toContain('script-run')
  })
})

describe('the office door’s instructions', () => {
  const MAX_INSTRUCTION_CHARS = 2_000

  it(`name what an agent can work on in one line per domain, and stay under ${MAX_INSTRUCTION_CHARS} characters`, () => {
    const lines = capabilityLines()
    expect(lines.length).toBeGreaterThan(5)
    for (const line of lines) expect(MCP_INSTRUCTIONS).toContain(line)
    expect(lines.map((line) => line.slice(2, line.indexOf(':')))).toContain('documents')
    expect(`${CODE_MODE_FIRST}\n\n${OFFICE_SERVER_INSTRUCTION}\n\n${MCP_INSTRUCTIONS}`.length).toBeLessThan(MAX_INSTRUCTION_CHARS)
  })

  it('say before anything about files that a Notion page moves over as a page', () => {
    expect(MCP_INSTRUCTIONS).toMatch(/A Notion page moves over as a page, never a file: .*`as: page`/)
    expect(MCP_INSTRUCTIONS.indexOf('Notion')).toBeLessThan(MCP_INSTRUCTIONS.indexOf('Word'))
  })

  it('name no domain of the platform door', () => {
    expect(capabilityLines().some((line) => line.startsWith('- platform:'))).toBe(false)
  })

  it('name no noun some caller is not offered: sharing needs a sensitive grant, which a turn never holds', () => {
    const named = capabilityLines().join('\n')
    expect(named).toContain('cross project')
    expect(named).not.toContain('sharing')
  })
})

describe('the agent door handler', () => {
  const handler = createAgentDoorHandler(() => undefined)
  const toolsList = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }

  it.each(['application/json', 'application/json, text/event-stream', '*/*'])(
    'answers a 2025-era request with one JSON body when the client accepts JSON (Accept: %s)',
    async (accept) => {
      const response = await handler.fetch(legacyRequest(toolsList, accept), { authInfo })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toMatch(/^application\/json/)
      const message = (await response.json()) as { result: { tools: { name: string }[] } }
      expect(message.result.tools.map((tool) => tool.name)).toContain('read-operation')
    },
  )

  it('lets call-operation reach an agent read tool whose own `query` is a string', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    const call = {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'call-operation',
        arguments: { name: 'knowledge-search', input: { projectId: '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11', query: 'Stellplätze Wien' } },
      },
    }
    const response = await handler.fetch(legacyRequest(call, 'application/json'), { authInfo })
    const message = (await response.json()) as { result: { isError?: boolean; content: { text: string }[] } }
    const said = message.result.content[0]?.text ?? ''
    expect(said).not.toMatch(/must be object/)
    expect(said).toMatch(/^Failed on our side: .*cannot sign a request to the backend/)
  })
})

describe('what a client loads up front', () => {
  it('marks only the entry points to load although a Claude client defers MCP tools', async () => {
    const loaded = (await listTools()).filter((tool) => tool._meta?.['anthropic/alwaysLoad']).map((tool) => tool.name)
    expect(loaded).toEqual(['search-operations', 'describe-operation', 'read-operation', 'change-operation', 'delete-operation', 'report-missing-operation'])
    for (const tool of (await listTools()).filter((listed) => loaded.includes(listed.name))) {
      expect(tool._meta).toEqual({ 'anthropic/alwaysLoad': true })
    }
  })

  it('states each hint where it says something, and never the title twice', async () => {
    for (const tool of await listTools()) {
      expect(tool.annotations).not.toHaveProperty('title')
      expect(tool.annotations?.openWorldHint).toBe(false)
      if (!tool.annotations?.readOnlyHint) expect(typeof tool.annotations?.destructiveHint).toBe('boolean')
    }
    const listed = (name: string) => listedAnnotations(annotationsOf(findDoorOperation(name)!))
    expect(listed('project-list')).toEqual({ readOnlyHint: true, openWorldHint: false })
    expect(listed('document-update')).toEqual({ destructiveHint: true, openWorldHint: false })
    expect(listed('document-reingest')).toEqual({ destructiveHint: false, idempotentHint: true, openWorldHint: false })
  })
})
