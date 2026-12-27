/**
 * @vitest-environment node
 */
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type WebSocket, WebSocketServer } from 'ws'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))
const callOperation = vi.fn()
vi.mock('./dispatch', async (original) => ({ ...(await original<typeof import('./dispatch')>()), callOperation: (...args: unknown[]) => callOperation(...args) }))
vi.mock('./read-gate', async (original) => ({
  ...(await original<typeof import('./read-gate')>()),
  readGateFor: () => ({ beforeRead: async () => null, afterRead: async () => null, mayHandOnLink: async () => true }),
}))

import { AGENT_KIND } from '@/lib/agent-kind'
import { DOOR_OPERATIONS } from './catalog'
import { CODE_MODE_ONLY, CODE_RUN_META_KEY, callOperationTool, codeRunOf, describeOperation, searchOperations } from './discovery'
import { catalogText } from './door'
import { annotationsOf, isCodeTier, isMerged, routesOf } from './operation'
import type { AgentPrincipal } from './principal'
import { runScript } from './script-run'
import type { McpCallContext } from './telemetry'

const session = {
  userId: 'user_code',
  email: 'code@example.test',
  name: 'Code',
  accessToken: '',
  organizationId: 'org_code',
  organizationMembershipId: 'om_code',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const person: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'code', scopes: [] }
const turn: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }
const CREDENTIALS = [
  ['a person credential', person],
  ['a turn credential', turn],
] as const

const CODE_VALUES = [
  ['document-reingest', 'act', 'reindex-project', 'project-reindex'],
  ['document-reingest', 'act', 'reingest-failed', 'organization-failed-document-reingest'],
  ['document-list', 'view', 'deletions', 'deletion-list'],
] as const

type Hit = { name: string; codeOnly?: true; codeOnlyWhen?: string }

function hits(principal: AgentPrincipal, args: Record<string, unknown>): Hit[] {
  return (searchOperations({ principal }, { limit: 50, ...args }).structuredContent as { operations: Hit[] }).operations
}

function described(principal: AgentPrincipal, args: Record<string, unknown>): Record<string, unknown> {
  return describeOperation({ principal }, args).structuredContent as Record<string, unknown>
}

function problemCode(result: { structuredContent?: unknown }): string | undefined {
  return (result.structuredContent as { problem?: { code?: string } } | undefined)?.problem?.code
}

beforeEach(() => {
  callOperation.mockReset()
  callOperation.mockResolvedValue({ ok: true, status: 200, body: { items: [] } })
})

describe('a code-mode value is the operation’s property, honoured on every door path', () => {
  it('is declared only where script-run may run it: never destructive, sensitive or the person’s decision', () => {
    const declared = DOOR_OPERATIONS.flatMap((op) => (isMerged(op) ? Object.values(op.variants).flatMap(routesOf) : [op])).filter(
      (route) => route.tier === 'code',
    )
    expect(declared.map((route) => route.name).sort()).toEqual(CODE_VALUES.map(([, , , route]) => route).sort())
    for (const route of declared) {
      expect(annotationsOf(route).destructiveHint, route.name).toBe(false)
      expect(route.personDecides ?? route.personDecidesWhen ?? route.sensitivity ?? route.requiresPersonConfirmation, route.name).toBeUndefined()
    }
    for (const op of DOOR_OPERATIONS.filter(isMerged)) {
      for (const routes of Object.values(op.variants)) {
        const tiers = new Set(routesOf(routes).map((route) => route.tier === 'code'))
        expect(tiers.size, `${op.name}: both routes of a shelf pair share one tier`).toBe(1)
        expect(isCodeTier(routes)).toBe(tiers.has(true))
      }
    }
  })

  describe.each(CREDENTIALS)('for %s', (_, principal) => {
    it('search-operations does not rank a code-mode value by default', () => {
      const found = hits(principal, { query: 'rebuild index pending failed deletions every failed document' })
      expect(found.some((hit) => hit.codeOnlyWhen !== undefined || hit.codeOnly)).toBe(false)
      const rankOf = (code: boolean) => {
        const names = hits(principal, { query: 'pending and failed deletions compliance', code }).map((hit) => hit.name)
        return names.includes('document-list') ? names.indexOf('document-list') : names.length
      }
      expect(rankOf(true)).toBeLessThan(rankOf(false))
    })

    it('search-operations ranks them when asked for code mode, and names which values', () => {
      const found = hits(principal, { query: 'pending and failed deletions compliance', code: true })
      expect(found.find((hit) => hit.name === 'document-list')).toMatchObject({ codeOnlyWhen: 'view: deletions' })
      const reindex = hits(principal, { query: 'rebuild a project document index', code: true })
      expect(reindex.find((hit) => hit.name === 'document-reingest')).toMatchObject({ codeOnlyWhen: 'act: reindex-project, reingest-failed' })
    })

    it.each(['project-reindex', 'document-reingest'])('search-operations finds them by the exact name %s', (name) => {
      expect(hits(principal, { query: name }).find((hit) => hit.name === 'document-reingest')).toMatchObject({
        codeOnlyWhen: 'act: reindex-project, reingest-failed',
      })
    })

    it('describe-operation lists the values and says they run from script-run', () => {
      const outline = described(principal, { name: 'document-reingest' })
      expect(outline.codeOnly).toEqual(['reindex-project', 'reingest-failed'])
      expect(outline.runsFrom).toContain('script-run')
      expect((outline.variants as Record<string, string>)['reindex-project']).toMatch(/\(code mode only\)$/)
      expect((outline.variants as Record<string, string>).reingest).not.toMatch(/code mode/)
      for (const [name, , variant] of CODE_VALUES) {
        expect(described(principal, { name, variant })).toMatchObject({ tier: 'code', runsFrom: expect.stringContaining('script-run') })
      }
      expect(described(principal, { name: 'document-reingest', variant: 'reingest' }).tier).toBeUndefined()
    })

    it.each(CODE_VALUES)('call-operation refuses %s %s %s with a pointer to script-run', async (name, discriminator, value, route) => {
      const refused = await callOperationTool({ principal }, { name, input: { [discriminator]: value, params: { id: 'p1' } } })
      expect(refused.isError).toBe(true)
      expect(problemCode(refused)).toBe(CODE_MODE_ONLY)
      expect(JSON.stringify(refused.content)).toContain('script-run')
      const byOldName = await callOperationTool({ principal }, { name: route, input: { params: { id: 'p1' } } })
      expect(JSON.stringify(byOldName.content)).toContain('script-run')
      expect(callOperation).not.toHaveBeenCalled()
    })

    it('a call a code run makes passes the tier, and a call without the mark does not', async () => {
      const args = { name: 'document-list', input: { view: 'deletions' } }
      const marked = codeRunOf({ principal }, { [CODE_RUN_META_KEY]: true })
      expect(marked.codeRun).toBe(true)
      expect(codeRunOf({ principal }, { [CODE_RUN_META_KEY]: 'yes' }).codeRun).toBeUndefined()
      expect(problemCode(await callOperationTool(marked, args))).toBeUndefined()
      expect(callOperation).toHaveBeenCalledTimes(1)
      expect(problemCode(await callOperationTool({ principal }, { name: 'document-list', input: { view: 'documents', shelf: 'office_shelf', query: {} } }))).toBeUndefined()
    })

    it('the catalog and the capability list stay on the common values', () => {
      const text = catalogText({ principal })
      expect(text).toContain('`document-reingest`')
      expect(text).toContain('code: true')
      expect(text).not.toMatch(/rebuild a project’s search index|pending deletions/)
    })
  })

  it('every path answers the same for both credentials', async () => {
    const [own, outside] = [turn, person].map((principal) => ({
      search: { ...hits(principal, { query: 'project-reindex' }).find((hit) => hit.name === 'document-reingest'), callWith: undefined },
      describe: described(principal, { name: 'document-reingest', variant: 'reindex-project' }).runsFrom,
    }))
    expect(own).toEqual(outside)
    const refusals = await Promise.all(
      [turn, person].map((principal) => callOperationTool({ principal }, { name: 'document-reingest', input: { act: 'reindex-project', params: { id: 'p1' } } })),
    )
    expect(refusals[0]?.content).toEqual(refusals[1]?.content)
  })

})

describe('script-run runs a code-mode value', () => {
  let server: WebSocketServer
  let runnerUrl = ''

  beforeAll(async () => {
    server = new WebSocketServer({ port: 0, path: '/run' })
    server.on('connection', (socket: WebSocket) => {
      socket.once('message', () => {
        socket.once('message', (raw) => {
          socket.send(JSON.stringify({ type: 'result', status: 200, body: { status: 'ok', value: JSON.parse(String(raw)), stdout: '', stderr: '', files: [], durationMs: 1 } }))
        })
        socket.send(JSON.stringify({ type: 'tool_call', id: 1, name: 'document_list', args: { view: 'deletions' } }))
      })
    })
    await new Promise((done) => server.once('listening', done))
    runnerUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(() => {
    server.close()
  })

  beforeEach(() => {
    vi.stubEnv('CODE_RUNNER_URL', runnerUrl)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('where call-operation refuses it', async () => {
    const ctx: McpCallContext = { principal: { ...person, door: 'office' } }
    const result = await runScript(ctx, { source: 'export default async () => null', operations: ['document-list'] })
    const value = (result.structuredContent as { value: { ok: boolean }; calls: { ok: boolean }[] }).value
    expect(value.ok).toBe(true)
    expect((result.structuredContent as { calls: { operation: string; ok: boolean }[] }).calls).toEqual([{ operation: 'document-list', ok: true }])
    expect(callOperation).toHaveBeenCalledTimes(1)
  })
})
