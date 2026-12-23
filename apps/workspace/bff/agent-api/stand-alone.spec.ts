/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ownTurn } from '@/lib/autonomy/testing/own-turn'
import type { AgentOperation } from './operation'
import type { AgentPrincipal } from './principal'

const service = vi.hoisted(() => ({ workModeView: vi.fn() }))
vi.mock('@/lib/autonomy/service', () => service)
vi.mock('@/lib/proposals/standing-yes', () => ({ leaveToPerson: vi.fn(), runOnStandingYes: vi.fn() }))
vi.mock('@/lib/proposals/repository', () => ({ findProposedChange: vi.fn() }))

import { mayRun, waitsFor, weighCall } from './stand-alone'

const ANNA = { userId: 'user_anna', organizationId: 'org_1', email: 'anna@example.test' } as unknown as AuthorizedSession
const weigh = vi.fn()
const operation = (over: Partial<AgentOperation> = {}): AgentOperation =>
  ({ name: 'project-folder-create', standsAlone: async () => ({ weigh, measure: vi.fn() }), ...over }) as unknown as AgentOperation
const mine = (over: Partial<AgentPrincipal> = {}) => ownTurn(ANNA, 'conv-1', 'proj-1', over)
const signed = (over: object) => ({ decision: { ...mine().decision, ...over } }) as Partial<AgentPrincipal>
const said = async (principal: AgentPrincipal, op = operation(), inScript = false) => weighCall(principal, op, {}, inScript)

beforeEach(() => {
  vi.clearAllMocks()
  service.workModeView.mockResolvedValue({ mode: 'report', allowed: true })
  weigh.mockResolvedValue({ asks: [], facts: {} })
})

describe('whether a call counts as the person’s own', () => {
  it('does when they typed the question into their own chat', async () => {
    expect(mayRun(await said(mine()))).toBe(true)
  })

  it.each<[string, Partial<AgentPrincipal>]>([
    ['an agent from outside', { credential: 'person' }],
    ['a question nobody typed', { typedByPerson: undefined }],
    ['no conversation', { conversationId: undefined }],
    ['no signed decision', { decision: undefined }],
    ['a decision for another conversation', signed({ conversationId: 'conv-2' })],
    ['a decision for somebody else', signed({ userId: 'user_ben' })],
    ['a decision of another office', signed({ organizationId: 'org_2' })],
    ['a run', signed({ kind: 'run' })],
  ])('does not with %s, and the mode is not even read', async (_what, over) => {
    expect(await said(mine(over))).toBeNull()
    expect(service.workModeView).not.toHaveBeenCalled()
  })

  it('does not inside a script, nor for an operation marked sensitive', async () => {
    expect(await said(mine(), operation(), true)).toBeNull()
    expect(await said(mine(), operation({ sensitivity: 'control' } as Partial<AgentOperation>))).toBeNull()
  })
})

describe('what the mode adds', () => {
  it('nothing while the person has everything asked, or their office does', async () => {
    service.workModeView.mockResolvedValue({ mode: 'ask', allowed: true })
    expect(await said(mine())).toBeNull()
    expect(weigh).not.toHaveBeenCalled()
  })

  it('asks for an operation without facts of its own', async () => {
    const call = await said(mine(), operation({ name: 'document-delete', standsAlone: undefined }))
    expect(mayRun(call)).toBe(false)
    expect(call?.weighed.asks).toEqual([{ code: 'always_asks' }])
  })

  it('asks when the facts say so', async () => {
    weigh.mockResolvedValue({ asks: [{ code: 'comes_back' }], facts: {} })
    const call = await said(mine())
    expect(mayRun(call)).toBe(false)
    expect(call?.weighed.asks.map(({ code }) => code)).toEqual(['comes_back'])
  })

  it.each([
    ['the facts', () => weigh.mockRejectedValue(new Error('down'))],
    ['the mode', () => service.workModeView.mockRejectedValue(new Error('down'))],
  ])('asks when %s cannot be read', async (_what, breakIt) => {
    breakIt()
    const call = await said(mine())
    expect(mayRun(call)).toBe(false)
    expect(call?.weighed.asks).toEqual([{ code: 'not_established' }])
  })
})

describe('how long the agent waits for a change to end', () => {
  it('lets the person see the running line soon, and always answers before the door’s client gives up', () => {
    expect(waitsFor(0)).toBe(25_000)
    expect(waitsFor(90_000)).toBe(15_000)
    expect(waitsFor(115_000)).toBe(5_000)
  })
})
