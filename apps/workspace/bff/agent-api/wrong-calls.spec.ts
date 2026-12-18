/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ran = vi.hoisted((): string[] => [])

vi.mock('./dispatch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dispatch')>()
  return {
    ...actual,
    callOperation: vi.fn(async (op: Parameters<typeof actual.callOperation>[0], input: Parameters<typeof actual.callOperation>[1]) => {
      actual.validateOperationInput(op, input)
      ran.push(`${op.method} ${op.name}`)
      return { status: 200, ok: true, body: { ran: op.name } }
    }),
  }
})
vi.mock('./backend-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./backend-operations')>()),
  callBackendOperation: vi.fn(async (name: string) => {
    ran.push(`GET ${name}`)
    return { status: 200, ok: true, body: { result: 'read' } }
  }),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { callOperationTool } from './discovery'
import { WRONG_CALLS, type WrongCall } from './testing/wrong-calls'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: ['ifc-models'],
}
const ctx = { principal: { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] } } as Parameters<typeof callOperationTool>[0]

const textOf = (result: { content: readonly unknown[] }): string => (result.content[0] as { text: string }).text

function detailOf(result: { structuredContent?: unknown }): unknown {
  return (result.structuredContent as { problem?: { detail?: unknown } } | undefined)?.problem?.detail
}

const SEND = /^Send: call-operation (\{.*\})$/m

beforeEach(() => {
  ran.length = 0
})

describe('a wrong call is refused and comes back corrected', () => {
  it('covers the kinds of wrong guesses that were measured', () => {
    expect(WRONG_CALLS.length).toBeGreaterThanOrEqual(60)
  })

  it.each(WRONG_CALLS.map((call): [string, WrongCall] => [call.label, call]))('%s', async (_label, { send, right, names }) => {
    const refused = await callOperationTool(ctx, send)
    expect(refused.isError).toBe(true)
    expect(ran).toEqual([])
    const text = textOf(refused)
    expect(text.split('\n')[0]).toMatch(/^Not (run|found): /)
    expect(text).not.toContain('"type":"object"')
    expect(detailOf(refused)).toBe(text)
    for (const name of names ?? []) expect(text).toContain(name)
    const printed = SEND.exec(text)?.[1]
    if (right === undefined) {
      expect(printed).toBeUndefined()
      return
    }
    expect(JSON.parse(printed ?? 'null')).toEqual(right)
    const run = await callOperationTool(ctx, JSON.parse(printed as string))
    expect(textOf(run)).not.toMatch(/^Not /)
    expect(run.isError).toBeFalsy()
    const [call, ...before] = [...ran].reverse()
    expect(call).toBeDefined()
    expect(before.every((read) => read.startsWith('GET '))).toBe(true)
    expect(before.length).toBeLessThanOrEqual(1)
  })

  it.each(['__proto__', 'constructor'])('refuses a field called %s and leaves every other object as it was', async (key) => {
    const { name, input } = WRONG_CALLS[0].send as { name: string; input: object }
    const fields = JSON.stringify(input).slice(1, -1)
    for (const text of [`{${fields},"${key}":{"polluted":"yes"}}`, `{${fields},"body":{"${key}":{"prototype":{"polluted":"yes"}}}}`]) {
      const refused = await callOperationTool(ctx, { name, input: JSON.parse(text) })
      expect(refused.isError).toBe(true)
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    }
    expect(ran).toEqual([])
  })
})
