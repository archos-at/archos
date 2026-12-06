/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/conversations/repository', () => ({
  findConversationInOrg: vi.fn(async () => null),
  insertConversation: vi.fn(async () => null),
  insertMessages: vi.fn(async () => []),
}))
vi.mock('@/lib/turns/headless-turn', () => ({
  runHeadlessTurn: vi.fn(),
  chatSocketUrl: vi.fn(() => 'ws://agent.example.test:8000/websocket'),
}))
vi.mock('@/lib/turns/turn-context', async () => {
  const actual = await vi.importActual<typeof import('@/lib/turns/turn-context')>('@/lib/turns/turn-context')
  return { ...actual, resolveTurnContext: vi.fn(async () => ({ projectId: 'p1' })) }
})
vi.mock('@/lib/turns/turn-headers.js', () => ({ socketTurnHeaders: vi.fn(() => ({})) }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { findConversationInOrg, insertConversation, insertMessages } from '@/lib/conversations/repository'
import type { Conversation } from '@/lib/db/schema/conversations'
import type { PlanCheckRow } from '@/lib/db/schema/plan-checks'
import { runHeadlessTurn } from '@/lib/turns/headless-turn'
import { resolveTurnContext, TurnBudgetExhaustedError } from '@/lib/turns/turn-context'
import { handOffRun, runMessage, type HandOffRequest } from './hand-off'

const CHECK = '22222222-2222-4222-8222-222222222222'
const SESSION = { userId: 'user_anna', organizationId: 'org_1', name: 'Anna Weber' } as AuthorizedSession
const check = (over: Partial<PlanCheckRow> = {}) =>
  ({ id: CHECK, organizationId: 'org_1', projectId: 'p1', title: 'Check', conversationId: null, ...over }) as PlanCheckRow

let claim: ReturnType<typeof vi.fn<HandOffRequest['claim']>>
let release: ReturnType<typeof vi.fn<HandOffRequest['release']>>

const request = (over: Partial<PlanCheckRow> = {}): HandOffRequest => ({
  session: SESSION,
  check: check(over),
  claim,
  release,
  message: 'Run the plan check “Check”',
  conversationTitle: 'Plan check: Check',
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', 'secret')
  claim = vi.fn(async (conversationId: string) => check({ status: 'running', conversationId }))
  release = vi.fn(async () => null)
  vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'started' })
})

afterEach(() => vi.unstubAllEnvs())

describe('handOffRun', () => {
  it('opens a project conversation and posts the person’s request as a turn with the check’s id', async () => {
    const outcome = await handOffRun(request())
    expect(outcome.kind).toBe('started')
    const conversationId = vi.mocked(insertConversation).mock.calls[0][0].id
    expect(vi.mocked(insertConversation).mock.calls[0][0]).toMatchObject({ projectId: 'p1', createdBy: 'user_anna' })
    expect(claim).toHaveBeenCalledWith(conversationId)
    expect(vi.mocked(insertMessages).mock.calls[0][0][0]).toMatchObject({ id: CHECK, role: 'user', conversationId })
    const sent = vi.mocked(runHeadlessTurn).mock.calls[0][0].message
    expect(sent).toMatchObject({ message_id: CHECK, trigger: { kind: 'plan_check', event_id: CHECK } })
  })

  it('reuses the conversation the plan was proposed in when it is the person’s', async () => {
    vi.mocked(findConversationInOrg).mockResolvedValue({ id: 's_own', projectId: 'p1', createdBy: 'user_anna', deletedAt: null } as Conversation)
    await handOffRun(request({ conversationId: 's_own' }))
    expect(insertConversation).not.toHaveBeenCalled()
    expect(claim).toHaveBeenCalledWith('s_own')
  })

  it('does not post anything when somebody else started it first', async () => {
    claim.mockResolvedValue(null)
    expect((await handOffRun(request())).kind).toBe('taken')
    expect(runHeadlessTurn).not.toHaveBeenCalled()
  })

  it('puts the check back to planned when the agent cannot take it', async () => {
    vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'unavailable', reason: 'down' })
    expect(await handOffRun(request())).toMatchObject({ kind: 'failed', budget: false })
    expect(release).toHaveBeenCalled()
  })

  it('says so when the budget is spent', async () => {
    vi.mocked(resolveTurnContext).mockRejectedValue(new TurnBudgetExhaustedError('spent'))
    expect(await handOffRun(request())).toMatchObject({ kind: 'failed', budget: true })
    expect(release).toHaveBeenCalled()
    expect(insertMessages).not.toHaveBeenCalled()
  })
})

describe('runMessage', () => {
  it('asks for a turn only when the conversation is idle', () => {
    expect(runMessage({ checkId: CHECK, conversationId: 's', text: 't', authorName: null }).if_idle).toBe(true)
  })
})
