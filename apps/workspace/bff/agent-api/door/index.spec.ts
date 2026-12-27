/**
 * @vitest-environment node
 */
import { webcrypto } from 'node:crypto'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { BACKEND_OPERATIONS } from '../backend-operations'
import { AGENT_OPERATIONS } from '../catalog'
import { isAnyValueOfferedTo, isOnDoor } from '../exposure'
import { buildMcpServer } from '../mcp-server'
import type { AgentPrincipal } from '../principal'
import { DOOR_DOCS } from './docs.generated'
import * as discovery from '../discovery'
import { CATALOG_URI, DOOR_PROMPTS, PROJECT_URI_TEMPLATE, placeholdersOf, promptDoc } from './index'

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
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'c', scopes: [], session }
const inProduct: AgentPrincipal = { actor: 'piloti', credential: 'turn', clientId: null, scopes: [], session }

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

async function rpc(principal: AgentPrincipal, method: string, params: Record<string, unknown> = {}) {
  const handler = createMcpHandler(() => buildMcpServer(principal), { responseMode: 'json' })
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  )
  const raw = await response.text()
  const data = raw.split('\n').find((line) => line.startsWith('data:'))
  return JSON.parse(data ? data.slice(5) : raw) as { result?: Record<string, unknown>; error?: { message: string } }
}

describe('resources for an outside agent', () => {
  it('lists in the catalog what this caller may run, and nothing it may not', async () => {
    const { result } = await rpc(outside, 'resources/read', { uri: CATALOG_URI })
    const text = (result?.contents as { text: string }[])[0].text
    expect(text).toContain('`project-list` (read)')
    const withheld = AGENT_OPERATIONS.find((op) => !isAnyValueOfferedTo('person', op.name))
    if (withheld) expect(text).not.toContain(`\`${withheld.name}\``)
  })
})

describe('the door docs', () => {
  it('has a Markdown file for every prompt, asking for exactly its arguments', () => {
    for (const prompt of DOOR_PROMPTS) {
      expect(placeholdersOf(promptDoc(prompt.name)).sort()).toEqual(Object.keys(prompt.args).sort())
    }
  })

  it('names only operations its door offers (ADR-0131, rule 8): the office guide an outside agent’s, the platform guide the platform door’s', () => {
    const names = new Set([...AGENT_OPERATIONS, ...BACKEND_OPERATIONS].map((op) => op.name))
    for (const [doc, text] of Object.entries(DOOR_DOCS)) {
      const offered = (name: string) => (doc.startsWith('platform/') ? isOnDoor(name, 'platform') : isAnyValueOfferedTo('person', name))
      for (const [, name] of text.matchAll(/`([a-z][a-z0-9]*(?:-[a-z0-9]+)+)`/g)) {
        if (names.has(name)) expect({ doc, name, offered: offered(name) }).toEqual({ doc, name, offered: true })
      }
    }
  })
})

describe('the in-product agent’s own client', () => {
  it('gets neither resources nor prompts: it reads neither, and the guide names its native tools', async () => {
    expect((await rpc(inProduct, 'resources/list')).error).toBeDefined()
    expect((await rpc(inProduct, 'prompts/list')).error).toBeDefined()
  })
})

const PROJECTS = [
  { id: 'p-1', name: 'Wohnhaus Kellermanngasse', projectName: 'Haus Josef', status: 'active', siteAddress: 'Kellermanngasse 8' },
  { id: 'p-2', name: 'Schulbau', projectName: null, status: 'active', siteAddress: null },
]

describe('completions and the project resource, through the real SDK', () => {
  it('completes a prompt’s project from the projects the person may open, by the name people use', async () => {
    const read = vi.spyOn(discovery, 'readOperationBody').mockImplementation(async (_ctx, _name, input) => {
      const wanted = String((input.query as { nameContains?: string } | undefined)?.nameContains ?? '').toLowerCase()
      return { body: PROJECTS.filter((p) => [p.name, p.projectName].some((n) => n?.toLowerCase().includes(wanted))) }
    })
    const { result } = await rpc(outside, 'completion/complete', {
      ref: { type: 'ref/prompt', name: 'project-briefing' },
      argument: { name: 'project', value: 'jos' },
    })
    expect((result?.completion as { values: string[] }).values).toEqual(['Haus Josef'])
    read.mockRestore()
  })

  it('loads an office skill with skill-get and completes its name from skill-get `view: search`', async () => {
    const read = vi.spyOn(discovery, 'readOperationBody').mockImplementation(async (_ctx, _name, input) => {
      if (input.view === 'search') return { body: { skills: [{ name: 'stair-check' }, { name: 'client-letter' }], total: 2 } }
      const wanted = (input.params as { name: string }).name
      return wanted === 'stair-check'
        ? { body: { skill: { name: 'stair-check', description: 'Checks stairs.', origin: 'org', body: 'Measure every riser.' } } }
        : { refusal: 'Unknown skill.', status: 404 }
    })
    const complete = await rpc(outside, 'completion/complete', { ref: { type: 'ref/prompt', name: 'office-skill' }, argument: { name: 'skill', value: 'stair' } })
    expect((complete.result?.completion as { values: string[] }).values).toEqual(['stair-check'])
    const loaded = await rpc(outside, 'prompts/get', { name: 'office-skill', arguments: { skill: 'stair-check' } })
    expect((loaded.result?.messages as { content: { text: string } }[])[0].content.text).toContain('Measure every riser.')
    const missing = await rpc(outside, 'prompts/get', { name: 'office-skill', arguments: { skill: 'nope' } })
    expect((missing.result?.messages as { content: { text: string } }[])[0].content.text).toContain('stair-check, client-letter')
    expect(read).toHaveBeenCalledWith(expect.anything(), 'skill-get', { view: 'search', query: { limit: expect.any(Number) } })
    expect(read).toHaveBeenCalledWith(expect.anything(), 'skill-get', { params: { name: 'stair-check' } })
    read.mockRestore()
  })

  it('reads the inbox as a resource, only what waits', async () => {
    const read = vi.spyOn(discovery, 'readOperationBody').mockResolvedValue({ body: { items: [{ id: 'i-1' }] } })
    const listed = (await rpc(outside, 'resources/list')).result?.resources as { uri: string }[]
    expect(listed.map((resource) => resource.uri)).toContain('workspace://inbox')
    const { result } = await rpc(outside, 'resources/read', { uri: 'workspace://inbox' })
    expect(JSON.parse((result?.contents as { text: string }[])[0].text)).toEqual({ items: [{ id: 'i-1' }] })
    expect(read).toHaveBeenCalledWith(expect.anything(), 'inbox-get', { view: 'list', query: { filter: 'pending' } })
    read.mockRestore()
  })

  it('lists the person’s projects as attachable resources and reads one as its overview', async () => {
    const read = vi.spyOn(discovery, 'readOperationBody').mockImplementation(async (_ctx, name) =>
      name === 'project-list' ? { body: PROJECTS } : { body: { project: { id: 'p-1' }, counts: { documents: 1 } } },
    )
    const templates = (await rpc(outside, 'resources/templates/list')).result?.resourceTemplates as { uriTemplate: string }[]
    expect(templates.map((t) => t.uriTemplate)).toContain(PROJECT_URI_TEMPLATE)
    const listed = (await rpc(outside, 'resources/list')).result?.resources as { uri: string; name: string }[]
    expect(listed).toContainEqual(expect.objectContaining({ uri: 'workspace://project/p-1', name: 'Haus Josef' }))
    const { result } = await rpc(outside, 'resources/read', { uri: 'workspace://project/p-1' })
    expect(JSON.parse((result?.contents as { text: string }[])[0].text)).toEqual({ project: { id: 'p-1' }, counts: { documents: 1 } })
    expect(read).toHaveBeenCalledWith(expect.anything(), 'project-get', { view: 'overview', params: { id: 'p-1' } })
    read.mockRestore()
  })

  it.each([
    [404, -32602],
    [403, -32602],
    [500, -32603],
  ])('answers a project it could not read (%i) as an error, not as its content', async (status, code) => {
    const read = vi.spyOn(discovery, 'readOperationBody').mockResolvedValue({ refusal: 'No such project.', status })
    const { result, error } = await rpc(outside, 'resources/read', { uri: 'workspace://project/p-1' })
    expect(result).toBeUndefined()
    expect(error).toMatchObject({ code, message: expect.stringContaining('No such project.') })
    read.mockRestore()
  })
})
