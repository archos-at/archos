/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const answers = vi.hoisted(() => new Map<string, { status: number; ok: boolean; body: unknown }>())
const sent = vi.hoisted((): { name: string; input: unknown }[] => [])

vi.mock('./dispatch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dispatch')>()
  return {
    ...actual,
    callOperation: vi.fn(async (op: Parameters<typeof actual.callOperation>[0], input: Parameters<typeof actual.callOperation>[1]) => {
      actual.validateOperationInput(op, input)
      sent.push({ name: op.name, input })
      return answers.get(op.name) ?? { status: 404, ok: false, body: { error: 'Not there' } }
    }),
  }
})
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { AGENT_OPERATIONS, findOperation } from './catalog'
import { callOperation, validateOperationInput } from './dispatch'
import { callOperationTool } from './discovery'
import { flatFieldsOf } from './flat-input'
import { annotationsOf } from './operation'
import { VERSION_GUARDS } from './version-conflict'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: ['drawing-measure'],
}
const ctx = { principal: { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] } } as Parameters<typeof callOperationTool>[0]

const PROJECT = '11111111-1111-4111-8111-111111111111'
const fact = (value: unknown) => ({ value, confidence: 'confirmed', source: 'user_confirmed', updatedAt: '2026-12-17T09:30:00.000Z' })

const replace = {
  name: 'project-profile-replace',
  input: { id: PROJECT, ifMatch: '3', facts: { storeys: fact(4), use: fact('office') }, goals: {}, unknowns: [], assumptions: {} },
}

const MOVED_ON = { status: 409, ok: false, body: { error: 'The profile has moved on', code: 'CONFLICT' } }

const textOf = (result: { content: readonly unknown[] }): string => (result.content[0] as { text: string }).text

beforeEach(() => {
  answers.clear()
  sent.length = 0
})

describe('a save against an older version', () => {
  it('says what changed since and prints the call that saves anyway, which then goes through', async () => {
    answers.set('project-profile-replace', MOVED_ON)
    answers.set('project-profile-get', {
      status: 200,
      ok: true,
      body: { profileVersion: 5, profile: { facts: { storeys: fact(5), use: fact('office') }, goals: {}, unknowns: [], assumptions: {} } },
    })
    const refused = await callOperationTool(ctx, replace)
    const text = textOf(refused)
    expect(refused.isError).toBe(true)
    expect(text).toMatch(/^Not saved: the profile is at "5", you sent "3"\. Changed since: storeys, by a person, 2026-12-17 09:30 UTC, now 5\./)
    const printed = JSON.parse(/^Send: (?:read|change|delete)-operation (\{.*\})$/m.exec(text)?.[1] ?? 'null') as { input: { ifMatch: string } }
    expect(printed.input.ifMatch).toBe('5')

    answers.set('project-profile-replace', { status: 200, ok: true, body: { saved: true } })
    const saved = await callOperationTool(ctx, printed)
    expect(saved.isError).toBeFalsy()
    expect(sent.at(-1)?.name).toBe('project-profile-replace')
  })

  it('finds a changed room on a later page of the room list', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    const roomId = '22222222-2222-4222-8222-222222222222'
    answers.set('document-room-update', { status: 409, ok: false, body: { error: 'Somebody changed this room', code: 'CONFLICT' } })
    const real = vi.mocked(callOperation).getMockImplementation()!
    vi.mocked(callOperation).mockImplementation(async (op, input, ...rest) => {
      if (op.name !== 'document-rooms-list') return real(op, input, ...rest)
      validateOperationInput(op, input)
      const later = input.query?.cursor === 'MjA'
      const pages = later ? [{ rooms: [{ id: roomId, revision: 4 }] }] : []
      return { status: 200, ok: true, body: { pages, nextCursor: later ? null : 'MjA' } }
    })

    const call = { name: 'drawing-change', input: { act: 'room-correct', id: PROJECT, roomId, expectedRevision: 2, points: [[0, 0], [1, 0], [1, 1]] } }
    const text = textOf(await callOperationTool(ctx, call))

    expect(text).toMatch(/^Not saved: the room is at 4, you sent 2\./)
    vi.mocked(callOperation).mockImplementation(real)
  })

  it('answers the refusal as it came when the version now cannot be read', async () => {
    answers.set('project-profile-replace', MOVED_ON)
    const text = textOf(await callOperationTool(ctx, replace))
    expect(text).toMatch(/^Not (run|saved): The profile has moved on/)
    expect(text).not.toContain('Send:')
  })

  it.each(Object.entries(VERSION_GUARDS))('%s names a field of its own and a read', (name, guard) => {
    const op = findOperation(name)
    expect(op, name).toBeDefined()
    if (guard.field !== 'ifMatch') expect([...flatFieldsOf(op as NonNullable<typeof op>).known.keys()]).toContain(guard.field)
    const read = findOperation(guard.read)
    expect(read && annotationsOf(read).readOnlyHint, guard.read).toBe(true)
  })

  it('covers every operation that takes If-Match or an expected state', () => {
    const guarded = AGENT_OPERATIONS.filter(
      (op) => op.ifMatchHeader || [...flatFieldsOf(op).known.keys()].some((field) => /^(ifMatch|expected(Revision|Status))$/.test(field)),
    ).map((op) => op.name)
    expect(guarded.filter((name) => !VERSION_GUARDS[name])).toEqual([])
  })
})
