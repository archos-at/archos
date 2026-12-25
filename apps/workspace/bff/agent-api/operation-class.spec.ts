/**
 * @vitest-environment node
 */

import type { AddressInfo } from 'node:net'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type WebSocket, WebSocketServer } from 'ws'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'
import type { AgentOperation } from './operation'
import type { AgentPrincipal } from './principal'

const ran = vi.fn<(name: string) => void>()

vi.mock('./dispatch', async (original) => ({
  ...(await original<typeof import('./dispatch')>()),
  callOperation: async (op: { name: string }) => {
    ran(op.name)
    return { status: 400, ok: false, body: { error: 'the spec stops here' } }
  },
}))
vi.mock('./backend-operations', async (original) => ({
  ...(await original<typeof import('./backend-operations')>()),
  callBackendOperation: async (name: string) => {
    ran(name)
    return { status: 400, ok: false, body: { error: 'the spec stops here' } }
  },
}))
vi.mock('./backend-input', async (original) => ({ ...(await original<typeof import('./backend-input')>()), backendInputRefusal: () => null }))
vi.mock('./read-gate', async (original) => ({
  ...(await original<typeof import('./read-gate')>()),
  readGateFor: () => ({ beforeRead: async () => null, afterRead: async () => null, mayHandOnLink: async () => true }),
}))
vi.mock('./look-budget', async (original) => ({
  ...(await original<typeof import('./look-budget')>()),
  takeLook: async () => ({ before: 0 }),
  settleLook: async () => undefined,
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: () => undefined, recordOperationMissing: () => undefined }))
vi.mock('./script-run-skills', () => ({ RUN_SKILLS_ROOT: '/workspace/skills/', skillsForRun: async () => ({ files: [], skills: [], leftOut: {} }) }))
vi.mock('./script-run-design', async (original) => ({
  ...(await original<typeof import('./script-run-design')>()),
  designForRun: async () => ({ files: [], name: null, revision: null, leftOut: null }),
}))

const { AGENT_OPERATIONS, doorCallOf, variantOfRoute } = await import('./catalog')
const { BACKEND_OPERATIONS } = await import('./backend-operations')
const { runOperation } = await import('./discovery')
const { confirmThenRun } = await import('./confirmation')
const { agentWritesOf } = await import('./exposure')
const { buildMcpServer, createAgentDoorHandler } = await import('./mcp-server')
const { runScript, scriptToolName } = await import('./script-run')
const { canSee } = await import('./policy')
const { annotationsOf, SENSITIVITIES } = await import('./operation')
const { CLASS_TOOLS, classOf } = await import('./operation-class')

const PROJECT = '11111111-1111-4111-8111-111111111111'

const office: AgentPrincipal = {
  actor: 'external_agent',
  credential: 'person',
  clientId: 'c',
  scopes: [],
  sensitiveGrant: [...SENSITIVITIES],
  session: {
    userId: 'user_1',
    email: 'a@example.test',
    name: null,
    accessToken: '',
    organizationId: 'org_1',
    organizationMembershipId: 'om_1',
    role: 'admin',
    permissions: [],
    featureFlags: [...REGISTRY_FLAG_SLUGS],
  },
}
const platform: AgentPrincipal = { ...office, door: 'platform' }

const CLASSES = Object.keys(CLASS_TOOLS) as (keyof typeof CLASS_TOOLS)[]

/** The call that reaches one route: its operation, with the variant and shelf that pick it. */
function callFor({ name: route, shelfSelector }: AgentOperation): { name: string; input: Record<string, unknown> } {
  const { name, input } = doorCallOf(route)
  const shelf = variantOfRoute(route)?.shelf
  const named = shelf === 'project' || (!shelf && shelfSelector) ? { shelf: PROJECT } : shelf === 'personal' ? { shelf: 'personal' } : {}
  return { name, input: { ...input, ...named } }
}

const routes = [
  ...AGENT_OPERATIONS.map((op) => ({ name: op.name, annotations: annotationsOf(op), call: callFor(op), tier: op.tier, gated: op })),
  ...BACKEND_OPERATIONS.map((op) => ({ name: op.name, annotations: op.annotations, call: { name: op.name, input: {} }, tier: undefined, gated: op })),
]

const principalFor = (route: (typeof routes)[number]) => [office, platform].find((principal) => canSee(principal, route.gated))

beforeEach(() => ran.mockReset())

describe('every operation and variant of the catalog', () => {
  it('is reachable on a door, or is offered to none of the three tools', () => {
    expect(routes.filter(principalFor).length).toBeGreaterThan(200)
  })

  it('runs with exactly one of the three tools, and the other two answer with that one', async () => {
    const wrong: string[] = []
    for (const route of routes) {
      const principal = principalFor(route)
      if (!principal) continue
      const owner = classOf(route.annotations)
      for (const only of CLASSES) {
        ran.mockReset()
        const answer = await runOperation({ principal, only, ...(route.tier ? { codeRun: true as const } : {}) }, route.call.name, route.call.input)
        const reached = ran.mock.calls.some(([name]) => name === route.name)
        if (only === owner && !reached) wrong.push(`${route.name}: ${CLASS_TOOLS[only]} did not run it`)
        if (only === owner) continue
        const text = JSON.stringify(answer.content)
        if (ran.mock.calls.length > 0) wrong.push(`${route.name}: ${CLASS_TOOLS[only]} ran it`)
        if (!route.tier && !text.includes(CLASS_TOOLS[owner])) wrong.push(`${route.name}: ${CLASS_TOOLS[only]} does not name ${CLASS_TOOLS[owner]}: ${text}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('puts what removes, or replaces a whole content with nothing to bring it back, in the delete class', () => {
    const classNamed = (name: string) => classOf(annotationsOf(AGENT_OPERATIONS.find((op) => op.name === name) as AgentOperation))
    const lost = [
      'agent-change-undo',
      'answer-feedback-retract',
      'base-knowledge-unlist',
      'design-system-file-put',
      'design-system-update',
      'document-version-file-replace',
      'organization-instructions-set',
      'project-design-system-set',
      'project-person-update',
      'project-profile-patch',
      'project-profile-replace',
      'project-summary-generate',
      'skill-update',
    ]
    expect(lost.filter((name) => classNamed(name) !== 'delete')).toEqual([])
  })

  it('leaves with change what our own chat applies without a card, so it asks no more than before', () => {
    for (const name of ['document-version-content-replace', 'connector-call', 'project-intake-reading-withdraw']) {
      const op = AGENT_OPERATIONS.find((each) => each.name === name) as AgentOperation
      expect(classOf(annotationsOf(op)), name).toBe('change')
      expect(agentWritesOf(name), name).toBe('direct')
    }
  })

  it('asks the person nothing about a call made with the wrong tool', async () => {
    const run = vi.fn(async () => ({ content: [] }))
    const ctx = { principal: office, only: 'change' as const, confirmation: { codec: {} as never } }
    await confirmThenRun(ctx, {} as never, { operation: doorCallOf('project-delete').name, input: { ...doorCallOf('project-delete').input, id: PROJECT } as object }, run)
    expect(run).toHaveBeenCalledOnce()
    expect(ran).not.toHaveBeenCalled()
  })
})

type Listed = { name: string; title?: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }

async function rpc(method: string, params: unknown, principal: AgentPrincipal): Promise<{ tools: Listed[]; content: { text: string }[] }> {
  const handler = createAgentDoorHandler(() => undefined)
  const request = new Request('https://app.example.test/api/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'mcp-protocol-version': '2025-11-25' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const response = await handler.fetch(request, { authInfo: { token: '', clientId: 'c', scopes: [], extra: { principal } } })
  return ((await response.json()) as { result: Awaited<ReturnType<typeof rpc>> }).result
}

describe('tools/list', () => {
  beforeAll(() => vi.stubEnv('CODE_RUNNER_URL', 'https://runner.example.test'))
  afterAll(() => vi.unstubAllEnvs())

  it.each([
    ['office', office],
    ['platform', platform],
  ])('gives every tool of the %s door a title and hints, and none that mixes reading, changing and deleting', async (_door, principal) => {
    const { tools } = await rpc('tools/list', {}, principal)
    expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(Object.values(CLASS_TOOLS)))
    expect(tools.map((tool) => tool.name)).not.toContain('call-operation')
    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy()
      const { readOnlyHint, destructiveHint } = tool.annotations ?? {}
      expect(readOnlyHint === true || destructiveHint !== undefined, tool.name).toBe(true)
      const route = AGENT_OPERATIONS.find((op) => op.name === tool.name)
      if (route) expect(classOf({ readOnlyHint: readOnlyHint ?? false, destructiveHint: destructiveHint ?? false }), tool.name).toBe(classOf(annotationsOf(route)))
    }
    const hints = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]))
    expect(hints['read-operation']).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(hints['change-operation']).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    expect(hints['delete-operation']).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    if (principal === office) expect(hints['script-read']).toMatchObject({ readOnlyHint: true })
  })

  it('still runs call-operation for a client that calls it, on either class', async () => {
    await rpc('tools/call', { name: 'call-operation', arguments: { name: 'project-list' } }, office)
    await rpc('tools/call', { name: 'call-operation', arguments: { name: 'document-update', input: { act: 'archive', id: PROJECT } } }, office)
    expect(ran.mock.calls.map(([name]) => name)).toEqual(expect.arrayContaining(['project-list']))
    expect(ran.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps the one tool for our own agent, which asks through cards', () => {
    const turn: AgentPrincipal = { ...office, credential: 'turn' }
    expect(() => buildMcpServer(turn)).not.toThrow()
    return rpc('tools/list', {}, turn).then(({ tools }) => {
      const names = tools.map((tool) => tool.name)
      expect(names).toContain('call-operation')
      expect(names.filter((name) => Object.values<string>(CLASS_TOOLS).includes(name))).toEqual([])
    })
  })

  it('is what a plain server without a request builds too', () => {
    expect(createMcpHandler(() => buildMcpServer(office))).toBeDefined()
  })
})

describe('script-read', () => {
  let server: WebSocketServer
  const offered: string[] = []
  const calls = routes.filter((route) => canSee(office, route.gated))

  beforeAll(async () => {
    server = new WebSocketServer({ port: 0, path: '/run' })
    server.on('connection', (socket: WebSocket) => {
      let next = 0
      const call = () => {
        const route = calls[next]
        if (!route) {
          socket.send(JSON.stringify({ type: 'result', status: 200, body: { status: 'ok' } }))
          return
        }
        socket.send(JSON.stringify({ type: 'tool_call', id: next, name: scriptToolName(route.call.name), args: route.call.input }))
        next += 1
      }
      socket.on('message', (raw) => {
        const message = JSON.parse(String(raw)) as { type: string; tools?: string[] }
        if (message.type === 'run') offered.push(...(message.tools ?? []))
        call()
      })
    })
    await new Promise((done) => server.once('listening', done))
    vi.stubEnv('CODE_RUNNER_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  })

  afterAll(() => {
    server.close()
    vi.unstubAllEnvs()
  })

  it('runs no change and no deletion, whatever the script calls, and offers only tools that read', async () => {
    const source = [...new Set(calls.map((route) => `tools.${scriptToolName(route.call.name)}`))].join('\n')
    await runScript({ principal: office, only: 'read' }, { source, timeoutSeconds: 180 })
    const reading = new Set(calls.filter((route) => classOf(route.annotations) === 'read').map((route) => route.name))
    const reached = [...new Set(ran.mock.calls.map(([name]) => name))]
    expect(reached.filter((name) => !reading.has(name))).toEqual([])
    expect(reached.length).toBeGreaterThan(50)
    const readingTools = new Set(calls.filter((route) => reading.has(route.name)).map((route) => scriptToolName(route.call.name)))
    expect(offered.filter((tool) => !readingTools.has(tool))).toEqual([])
    expect(offered).not.toContain('project_delete')
  })
})
