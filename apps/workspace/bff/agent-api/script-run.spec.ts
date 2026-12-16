/**
 * @vitest-environment node
 */

import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type WebSocket, WebSocketServer } from 'ws'
import { AGENT_KIND } from '@/lib/agent-kind'


const visible = new Set(['project-list', 'document-delete', 'knowledge-search'])
const destructive = new Set(['document-delete'])

vi.mock('./policy', () => ({
  doorOfPrincipal: (principal: { door?: string }) => principal.door ?? 'office',
  findVisibleOperation: (_principal: unknown, name: string) => (visible.has(name) && name !== 'knowledge-search' ? { name } : undefined),
  findVisibleBackendOperation: (_principal: unknown, name: string) => (name === 'knowledge-search' ? { name } : undefined),
}))
vi.mock('./confirmation', () => ({
  needsThePerson: (_principal: unknown, call: { operation: string }) => destructive.has(call.operation),
}))
const callOperationTool = vi.fn()
vi.mock('./discovery-call', () => ({ callOperationTool: (...args: unknown[]) => callOperationTool(...args) }))
vi.mock('./telemetry', () => ({ recordOperationCalled: () => undefined }))

const { offersScriptRun, runScript, scriptToolName } = await import('./script-run')

type Received = { type: string; tools?: string[]; input?: unknown; timeoutMs?: number }

let server: WebSocketServer
let script: (socket: WebSocket, run: Received) => void
let runnerUrl = ""
const received: Received[] = []

beforeAll(async () => {
  server = new WebSocketServer({ port: 0, path: '/run' })
  server.on('connection', (socket) => {
    socket.once('message', (raw) => {
      const run = JSON.parse(String(raw)) as Received
      received.push(run)
      script(socket, run)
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
  received.length = 0
  callOperationTool.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const outside = { principal: { actor: 'external_agent', door: 'office' }, mode: 'discovery' } as never

function callsThen(calls: Array<{ name: string; args: unknown }>, finish: (replies: unknown[]) => unknown) {
  return (socket: WebSocket) => {
    const replies: unknown[] = []
    socket.on('message', (raw) => {
      replies.push(JSON.parse(String(raw)))
      if (replies.length === calls.length) {
        socket.send(JSON.stringify({ type: 'result', status: 200, body: finish(replies) }))
      }
    })
    calls.forEach((call, id) => socket.send(JSON.stringify({ type: 'tool_call', id, ...call })))
    if (calls.length === 0) socket.send(JSON.stringify({ type: 'result', status: 200, body: finish([]) }))
  }
}

describe('script-run, code mode for an outside agent', () => {
  it('is offered to an outside agent on the office door, never to the in-product agent or the platform door', () => {
    expect(offersScriptRun({ actor: 'external_agent', door: 'office' } as never)).toBe(true)
    expect(offersScriptRun({ actor: AGENT_KIND, door: 'office' } as never)).toBe(false)
    expect(offersScriptRun({ actor: 'external_agent', door: 'platform' } as never)).toBe(false)
  })

  it('names each operation for the script with _ for -', () => {
    expect(scriptToolName('project-list')).toBe('project_list')
  })

  it('hands the runner the declared names and answers a call with the operation run as the person', async () => {
    callOperationTool.mockResolvedValue({ content: [{ type: 'text', text: '{}' }], structuredContent: { projects: [{ id: 'p1' }] } })
    script = callsThen([{ name: 'project_list', args: { query: { nameContains: 'Holz' } } }], (replies) => ({
      status: 'ok',
      value: (replies[0] as { value: unknown }).value,
      stdout: '',
      stderr: '',
      files: [],
      durationMs: 12,
    }))
    const result = await runScript(outside, { source: 'export default async () => 1', operations: ['project-list'], input: { a: 1 } })

    expect(received[0]).toMatchObject({ type: 'run', tools: ['project_list'], input: { a: 1 }, timeoutMs: 60_000 })
    expect(callOperationTool).toHaveBeenCalledWith(outside, { name: 'project-list', input: { query: { nameContains: 'Holz' } } })
    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({ status: 'ok', value: { projects: [{ id: 'p1' }] }, calls: [{ operation: 'project-list', ok: true }] })
  })

  it('runs an agent read tool with its own arguments', async () => {
    callOperationTool.mockResolvedValue({ content: [{ type: 'text', text: 'passages' }] })
    script = callsThen([{ name: 'knowledge_search', args: { query: 'Brandabschottung' } }], (replies) => ({ status: 'ok', value: replies, files: [] }))
    await runScript(outside, { source: 'x', operations: ['knowledge-search'] })
    expect(callOperationTool).toHaveBeenCalledWith(outside, { name: 'knowledge-search', input: { query: 'Brandabschottung' } })
  })

  it('refuses inside a script what needs the person, and an operation it did not declare, without running either', async () => {
    script = callsThen(
      [
        { name: 'document_delete', args: { params: { id: 'd1' } } },
        { name: 'project_list', args: {} },
      ],
      (replies) => ({ status: 'ok', value: replies, files: [] }),
    )
    const result = await runScript(outside, { source: 'x', operations: ['document-delete'] })
    const replies = (result.structuredContent as { value: Array<{ ok: boolean; error: string }> }).value

    expect(callOperationTool).not.toHaveBeenCalled()
    expect(replies[0]).toMatchObject({ ok: false, error: expect.stringContaining('call-operation') })
    expect(replies[1]).toMatchObject({ ok: false, error: 'project_list was not named in operations.' })
  })

  it('refuses an unknown operation name before the run starts', async () => {
    const result = await runScript(outside, { source: 'x', operations: ['project-lst'] })
    expect(result.isError).toBe(true)
    expect(received).toHaveLength(0)
  })

  it('returns files up to 4 MiB in all and names the rest', async () => {
    const big = 4 * 1024 * 1024
    script = callsThen([], () => ({
      status: 'ok',
      value: null,
      files: [
        { path: '/workspace/a.csv', base64: 'YQ==', size: 1 },
        { path: '/workspace/b.pdf', base64: 'eA==', size: big },
      ],
    }))
    const result = await runScript(outside, { source: 'x' })
    const files = (result.structuredContent as { files: Array<{ path: string; base64?: string }> }).files

    expect(files[0].base64).toBe('YQ==')
    expect(files[1]).toEqual({ path: '/workspace/b.pdf', size: big })
    expect((result.content?.[0] as { text: string }).text).toContain('/workspace/b.pdf')
  })

  it('reports a failed script as an error with its stderr', async () => {
    script = callsThen([], () => ({ status: 'error', value: null, stderr: 'TypeError: x', files: [] }))
    const result = await runScript(outside, { source: 'x' })
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toMatchObject({ status: 'error', stderr: 'TypeError: x' })
  })
})
