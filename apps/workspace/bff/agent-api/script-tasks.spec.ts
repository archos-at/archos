/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/pinned-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/pinned-session')>()),
  MEMBERSHIP_RETRY_MS: 1,
  membershipNow: vi.fn(async () => 'member'),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))
const runScript = vi.fn()
vi.mock('./script-run', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./script-run')>()),
  runScript: (...args: unknown[]) => runScript(...args),
}))

import type { CallToolResult } from '@modelcontextprotocol/server'
import { type CacheStore, setCacheStore } from '@/lib/cache'
import { TASKS_EXTENSION } from './ask-calls'
import { createAgentDoorHandler } from './mcp-server'
import type { AgentPrincipal } from './principal'
import { SCRIPT_ANSWERS_DIRECTLY_MS } from './script-tasks'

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

const kept = new Map<string, string>()
let cacheDown = false
let meanwhile: (() => void) | undefined
const reachable = () => {
  if (cacheDown) throw new Error('cache down')
}
const memory = {
  get: async (key: string) => {
    reachable()
    return kept.get(key) ?? null
  },
  set: async (key: string, value: string) => {
    reachable()
    kept.set(key, value)
  },
  setIfAbsent: async (key: string, value: string) => {
    reachable()
    if (kept.has(key)) return false
    kept.set(key, value)
    return true
  },
  swap: async (key: string, held: string, next: string) => {
    reachable()
    meanwhile?.()
    meanwhile = undefined
    if (kept.get(key) !== held) return false
    kept.set(key, next)
    return true
  },
} as unknown as CacheStore

const handler = createAgentDoorHandler(() => undefined)
const TASKS = { extensions: { [TASKS_EXTENSION]: {} } }

type Message = { method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { code: number } }

async function modern(
  method: string,
  params: Record<string, unknown>,
  options: { capabilities?: object; principal?: AgentPrincipal; signal?: AbortSignal } = {},
): Promise<Message[]> {
  const name = params.name ?? params.taskId
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      signal: options.signal,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(typeof name === 'string' ? { 'mcp-name': name } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': options.capabilities ?? TASKS,
            'io.modelcontextprotocol/clientInfo': { name: 'spec', version: '1' },
          },
        },
      }),
    }),
    { authInfo: { token: '', clientId: 'c', scopes: [], extra: { principal: options.principal ?? outside } } },
  )
  const raw = await response.text()
  const data = raw.split('\n').filter((line) => line.startsWith('data:'))
  return data.length ? data.map((line) => JSON.parse(line.slice(5)) as Message) : [JSON.parse(raw) as Message]
}

const lastOf = (messages: Message[]) => messages[messages.length - 1]
const start = (options: Parameters<typeof modern>[2] = {}) => modern('tools/call', { name: 'script-run', arguments: { source: 'x' } }, options)
const get = async (taskId: string, principal = outside) => lastOf(await modern('tasks/get', { taskId }, { principal }))

const done: CallToolResult = { content: [{ type: 'text', text: 'Run ok in 9 ms; 0 calls.' }] }
const cancelled: CallToolResult = { isError: true, content: [{ type: 'text', text: 'The run was cancelled.' }] }

let finish: (result: CallToolResult) => void
let handed: AbortSignal

beforeEach(() => {
  vi.stubEnv('CODE_RUNNER_URL', 'http://runner.test')
  vi.useFakeTimers()
  setCacheStore(memory)
  kept.clear()
  cacheDown = false
  meanwhile = undefined
  runScript.mockReset()
  runScript.mockImplementation((_ctx: unknown, _args: unknown, signal: AbortSignal) => {
    handed = signal
    return new Promise<CallToolResult>((resolve) => {
      finish = resolve
      signal.addEventListener('abort', () => resolve(cancelled), { once: true })
    })
  })
})

afterEach(() => {
  finish?.(done)
  vi.useRealTimers()
  vi.unstubAllEnvs()
  setCacheStore(memory)
})

async function startedTask(options: Parameters<typeof modern>[2] = {}): Promise<string> {
  const answer = start(options)
  await vi.advanceTimersByTimeAsync(SCRIPT_ANSWERS_DIRECTLY_MS + 10)
  const { result } = lastOf(await answer)
  expect(result).toMatchObject({ resultType: 'task', status: 'working' })
  return String(result?.taskId)
}

describe('a script as an MCP task', () => {
  it('answers a short script as a plain call', async () => {
    runScript.mockResolvedValue(done)
    expect(lastOf(await start()).result).toMatchObject({ content: done.content })
    expect(kept.size).toBe(0)
  })

  it('hands a longer script over as a task, whose end carries the result', async () => {
    const taskId = await startedTask()
    expect((await get(taskId)).result).toMatchObject({ taskId, status: 'working' })
    finish(done)
    await vi.advanceTimersByTimeAsync(10)
    expect((await get(taskId)).result).toMatchObject({ status: 'completed', result: { content: done.content } })
  })

  it('goes on when the caller’s connection ends after the handover, and stops when it ends before', async () => {
    const connection = new AbortController()
    await startedTask({ signal: connection.signal })
    connection.abort()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(handed.aborted).toBe(false)
    finish(done)

    const early = new AbortController()
    const answer = start({ signal: early.signal }).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(100)
    early.abort()
    await vi.advanceTimersByTimeAsync(100)
    expect(handed.aborted).toBe(true)
    await answer
  })

  it('stops the script on tasks/cancel, through the store any replica reads', async () => {
    const taskId = await startedTask()
    expect(lastOf(await modern('tasks/cancel', { taskId })).error).toBeUndefined()
    await vi.advanceTimersByTimeAsync(2_100)
    expect(handed.aborted).toBe(true)
    expect((await get(taskId)).result).toMatchObject({ status: 'cancelled' })
  })

  it('is unknown to another person, another office and another client', async () => {
    const taskId = await startedTask()
    const others: AgentPrincipal[] = [
      { ...outside, session: { ...session, userId: 'user_2' } },
      { ...outside, session: { ...session, organizationId: 'org_2' } },
      { ...outside, clientId: 'other' },
    ]
    for (const principal of others) {
      expect((await get(taskId, principal)).error?.code).toBe(-32602)
      expect(lastOf(await modern('tasks/cancel', { taskId }, { principal })).error?.code).toBe(-32602)
    }
    await vi.advanceTimersByTimeAsync(2_100)
    expect(handed.aborted).toBe(false)
  })

  it('says the script broke off once its server stopped reporting', async () => {
    const taskId = await startedTask()
    const [key, value] = [...kept.entries()][0]
    finish(done)
    await vi.advanceTimersByTimeAsync(10)
    kept.set(key, JSON.stringify({ ...JSON.parse(value), aliveAt: Date.now() - 60_000 }))
    expect((await get(taskId)).result).toMatchObject({ status: 'completed', result: { isError: true } })
  })

  it('keeps the ending it told a client, and stops the script behind it', async () => {
    const taskId = await startedTask()
    const [key, value] = [...kept.entries()][0]
    kept.set(key, JSON.stringify({ ...JSON.parse(value), aliveAt: Date.now() - 60_000 }))
    const told = (await get(taskId)).result
    expect(told).toMatchObject({ status: 'completed', result: { isError: true } })
    await vi.advanceTimersByTimeAsync(2_100)
    expect(handed.aborted).toBe(true)
    finish(done)
    await vi.advanceTimersByTimeAsync(10)
    expect((await get(taskId)).result).toEqual(told)
  })

  it('tells the end that was stored while a reader was calling the script lost', async () => {
    const taskId = await startedTask()
    const [key, value] = [...kept.entries()][0]
    const stale = { ...JSON.parse(value), aliveAt: Date.now() - 60_000 }
    kept.set(key, JSON.stringify(stale))
    meanwhile = () => void kept.set(key, JSON.stringify({ ...stale, status: 'completed', result: done }))
    expect((await get(taskId)).result).toMatchObject({ status: 'completed', result: done })
  })

  it('stays a plain call when the task cannot be stored', async () => {
    cacheDown = true
    const answer = start()
    await vi.advanceTimersByTimeAsync(SCRIPT_ANSWERS_DIRECTLY_MS + 10)
    finish(done)
    await vi.advanceTimersByTimeAsync(10)
    expect(lastOf(await answer).result).toMatchObject({ content: done.content })
  })

  it('stays a plain call for a client that does not declare tasks', async () => {
    const answer = start({ capabilities: {} })
    await vi.advanceTimersByTimeAsync(SCRIPT_ANSWERS_DIRECTLY_MS + 10)
    finish(done)
    expect(lastOf(await answer).result).toMatchObject({ content: done.content })
    expect(kept.size).toBe(0)
  })

  it('pushes the end to a client that listens for it', async () => {
    const taskId = await startedTask()
    const heard = modern('subscriptions/listen', { notifications: { taskIds: [taskId] } })
    await vi.advanceTimersByTimeAsync(1_000)
    finish(done)
    await vi.advanceTimersByTimeAsync(2_000)
    const pushed = (await heard).filter((message) => message.method === 'notifications/tasks').map((message) => message.params?.status)
    expect(pushed).toEqual(['working', 'completed'])
  })
})
