/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => ({ handle: 'db' })) }))
vi.mock('@/lib/conversations/repository', () => ({ insertMessages: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn() }))
vi.mock('./document-thread', () => ({ ensureDocumentThread: vi.fn() }))
vi.mock('./repository', () => ({ findDocumentAnnotation: vi.fn() }))
vi.mock('./wake-repository', () => ({
  findWake: vi.fn(),
  settleWake: vi.fn(),
  countWakes: vi.fn(),
  insertWake: vi.fn(),
  handBackDelegation: vi.fn(),
}))
vi.mock('./attention', () => ({ onWakeEnded: vi.fn() }))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_scope: unknown, fn: () => unknown) => fn()) }))
vi.mock('@/lib/turns/headless-turn', () => ({ runHeadlessTurn: vi.fn(), chatSocketUrl: vi.fn(() => 'ws://aiq-agent:8000/websocket') }))
vi.mock('@/lib/turns/turn-context', async () => {
  const actual = await vi.importActual<typeof import('@/lib/turns/turn-context')>('@/lib/turns/turn-context')
  return { ...actual, resolveTurnContext: vi.fn() }
})

import { ForbiddenError } from '@/lib/api/errors'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { expectRegistered } from '@/test-utils/audit'
import { insertMessages } from '@/lib/conversations/repository'
import type { AgentWakeRow } from '@/lib/db/schema/document-annotations'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import type { AgentWakePayload } from '@/lib/jobs-queue/types'
import { verifyRequestContextEnvelope } from '@/lib/request-context'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { runHeadlessTurn, type HeadlessTurnRequest } from '@/lib/turns/headless-turn'
import { resolveTurnContext, TurnBudgetExhaustedError } from '@/lib/turns/turn-context'
import { publishToDocumentRoom } from '@/lib/realtime/document-channel'
import { onWakeEnded } from './attention'
import { ensureDocumentThread } from './document-thread'
import { findDocumentAnnotation, type AnnotationRecord } from './repository'
import { cornersOfBox, spansAnArea, type PagePoint } from './measure-shapes'
import { markRegion } from './region'
import { AGENT_WAKE_STOP_JOB } from './take-back'
import { MAX_WAKE_WAITS, runAgentWake, waitAfter } from './wake-job'
import { countWakes, findWake, handBackDelegation, settleWake } from './wake-repository'
import { delegationEventId, documentThreadConversationId, wakeTurnId } from './wake-ids'

const SECRET = 'wake-secret'
const DOC_ID = '11111111-1111-4111-8111-111111111111'
const MARK_ID = '22222222-2222-4222-8222-222222222222'
const REPLY_ID = '33333333-3333-4333-8333-333333333333'
const WAKE_ID = wakeTurnId(REPLY_ID)
const THREAD = documentThreadConversationId(DOC_ID, 'user_anna')

const PAYLOAD: AgentWakePayload = {
  wakeId: WAKE_ID,
  trigger: 'thread_mention',
  eventId: REPLY_ID,
  documentId: DOC_ID,
  annotationId: MARK_ID,
  actor: { userId: 'user_anna', email: 'anna@example.at' },
  waits: 0,
}

const SESSION: AuthorizedSession = {
  userId: 'user_anna',
  email: 'anna@example.at',
  name: 'Anna Berger',
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: ['agent-thread-replies'],
}

const DOC = { id: DOC_ID, scope: 'project', projectId: 'proj_1', filename: 'grundriss.pdf', displayName: 'Grundriss EG' } as Partial<Document> as Document

const MARK = {
  id: MARK_ID,
  number: 4,
  page: 2,
  shape: 'region',
  x: 0.1,
  y: 0.2,
  w: 0.3,
  h: 0.25,
  body: 'Türbreite prüfen',
  replies: [{ id: REPLY_ID, body: '  Stimmt die Breite?  ' }],
} as Partial<AnnotationRecord> as AnnotationRecord

const WAKE = { id: WAKE_ID, status: 'queued', createdAt: new Date('2026-10-13T10:00:00Z') } as Partial<AgentWakeRow> as AgentWakeRow

const NOT_LAST = { last: false }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('REQUIRE_AUTH', 'true')
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(findWake).mockResolvedValue(WAKE)
  vi.mocked(settleWake).mockResolvedValue(true)
  vi.mocked(countWakes).mockResolvedValue(0)
  vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(SESSION)
  vi.mocked(getAccessibleDocument).mockResolvedValue(DOC)
  vi.mocked(findDocumentAnnotation).mockResolvedValue(MARK)
  vi.mocked(loadOrganizationDirectory).mockResolvedValue(
    new Map([['user_anna', { userId: 'user_anna', email: 'anna@example.at', name: 'Anna Berger', profilePictureUrl: null }]])
  )
  vi.mocked(ensureDocumentThread).mockResolvedValue(THREAD)
  vi.mocked(resolveTurnContext).mockResolvedValue({
    scope: ['base_corpus', 'proj_1'],
    scopedCollections: [],
    header: 'c2NvcGU',
    conversationId: THREAD,
    organizationId: 'org_1',
    userId: 'user_anna',
    accessToken: '',
    projectId: 'proj_1',
    memoryReflectionEnabled: false,
  })
  vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'started' })
  vi.mocked(handBackDelegation).mockResolvedValue(true)
  vi.mocked(publishToDocumentRoom).mockResolvedValue(undefined)
  vi.mocked(onWakeEnded).mockResolvedValue(undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const sentRequest = (): HeadlessTurnRequest => vi.mocked(runHeadlessTurn).mock.calls[0][0]

describe('a wake that runs', () => {
  it('asks for an agent host that reads an outline, since the wake always sends one: an older host would refuse it', async () => {
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(sentRequest().requires).toContain('user_message.focus_region.points')
    expect(sentRequest().message).toMatchObject({ focus_region: { points: expect.any(Array) } })
  })

  it('sends the user_message the contract names, as the person, in their thread', async () => {
    await expect(runAgentWake('org_1', PAYLOAD, NOT_LAST)).resolves.toEqual({ done: true, payload: PAYLOAD })

    const request = sentRequest()
    expect(request.url).toBe('ws://aiq-agent:8000/websocket')
    expect(request.conversationId).toBe(THREAD)
    expect([...request.requires].sort()).toEqual([
      'user_message.focus_region',
      'user_message.focus_region.points',
      'user_message.if_idle',
      'user_message.reply_in_thread',
      'user_message.trigger',
    ])
    expect(request.message).toEqual({
      type: 'user_message',
      conversation_id: THREAD,
      message_id: WAKE_ID,
      text: 'Stimmt die Breite?',
      author_name: 'Anna Berger',
      focus_file_name: 'grundriss.pdf',
      focus_shelf: 'project',
      focus_document_id: DOC_ID,
      focus_region: { page: 2, points: cornersOfBox(0.1, 0.2, 0.3, 0.25), annotation_id: MARK_ID },
      reply_in_thread: true,
      trigger: { kind: 'thread_mention', event_id: REPLY_ID, annotation_id: MARK_ID },
      if_idle: true,
      reasoning_effort: 'low',
    })
    expect(settleWake).toHaveBeenCalledWith('org_1', WAKE_ID, { status: 'started' })
  })

  it('hands an Anmerkung on words over as those words, and names its thread by what woke it', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, shape: 'point', anchor: 'passage', passageExact: 'Die Tür ist breit' })
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    const { message, requires } = sentRequest()
    expect(message).toMatchObject({
      focus_passage: { text: 'Die Tür ist breit' },
      reply_in_thread: true,
      trigger: { annotation_id: MARK_ID },
    })
    expect(message).not.toHaveProperty('focus_region')
    expect(requires).toContain('user_message.focus_passage')
    expect(requires).not.toContain('user_message.focus_region')
  })

  it('waits for an agent host that takes the thread from what woke it: an older one would not withhold restricted sources there', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, anchor: 'passage', passageExact: 'Die Tür ist breit' })
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(sentRequest().requires).toContain('user_message.reply_in_thread.trigger')
  })

  it('hands a free-shape Anmerkung over as its own outline, and a pin as the box around it', async () => {
    const outline: PagePoint[] = [
      [0.1, 0.2],
      [0.4, 0.2],
      [0.25, 0.5],
    ]
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, shape: 'polygon', points: outline, w: null, h: null })
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)
    expect(vi.mocked(ensureDocumentThread).mock.calls[0]?.[2]).toEqual({ startedByAgent: true })
    expect(sentRequest().message.focus_region).toEqual({ page: 2, points: outline, annotation_id: MARK_ID })

    vi.mocked(runHeadlessTurn).mockClear()
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, shape: 'point', x: 0.5, y: 0.5, w: null, h: null })
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)
    expect(sentRequest().message.focus_region).toEqual({
      page: 2,
      points: cornersOfBox(0.46, 0.46, 0.08, 0.08),
      annotation_id: MARK_ID,
    })
  })

  it('hands a free shape whose points lie on one line over as the box around it, which the agent accepts', async () => {
    const flat: PagePoint[] = [
      [0.1, 0.2],
      [0.4, 0.2],
      [0.6, 0.2],
    ]
    const mark = { ...MARK, shape: 'polygon' as const, points: flat, w: null, h: null }
    vi.mocked(findDocumentAnnotation).mockResolvedValue(mark)
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)
    const sent = (sentRequest().message.focus_region?.points ?? []) as PagePoint[]
    expect(sent).toEqual(cornersOfBox(...markRegion(mark)))
    expect(spansAnArea(sent)).toBe(true)
  })

  it('opens the socket headless, with the signed envelope naming the person and their thread', async () => {
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    const { headers } = sentRequest()
    expect(headers['x-chat-mode']).toBe('headless')
    expect(headers['x-organization-id']).toBe('org_1')
    expect(headers).not.toHaveProperty('authorization')
    const envelope = verifyRequestContextEnvelope(
      headers['x-request-context'],
      headers['x-request-context-sig'],
      SECRET
    )
    expect(envelope).toMatchObject({ organizationId: 'org_1', userId: 'user_anna', projectId: 'proj_1', conversationId: THREAD })
    expect(resolveTurnContext).toHaveBeenCalledWith(SESSION, { projectId: 'proj_1', conversationId: THREAD })
  })

  it('writes the trigger into the thread once, under the turn id: who, which mark, what they wrote', async () => {
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(insertMessages).toHaveBeenCalledWith([
      expect.objectContaining({
        id: WAKE_ID,
        conversationId: THREAD,
        role: 'user',
        authorUserId: 'user_anna',
        content: 'Anna Berger in Anmerkung 4: „Stimmt die Breite?“',
        metadata: expect.objectContaining({
          trigger: expect.objectContaining({ kind: 'thread_mention', annotationId: MARK_ID, annotationNumber: 4 }),
        }),
      }),
    ])
  })

  it('opens the thread, writes into it and decides its context as the person, as a thread without a project is theirs alone (0269)', async () => {
    const { withTenant } = await import('@/lib/db/tenant-context')
    vi.mocked(withTenant).mockClear()
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    const asAnna = vi.mocked(withTenant).mock.calls.filter(([scope]) => (scope as { userId?: string }).userId === 'user_anna')
    expect(asAnna).toHaveLength(3)
    expect(asAnna.map(([scope]) => scope)).toEqual(Array(3).fill({ organizationId: 'org_1', userId: 'user_anna' }))
  })

  it('asks a delegated mark with what the mark says', async () => {
    const delegatedAt = new Date('2026-10-13T09:59:00Z')
    const eventId = delegationEventId(MARK_ID, delegatedAt)
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, delegatedBy: 'user_1', delegatedAt })
    await runAgentWake('org_1', { ...PAYLOAD, trigger: 'assigned', eventId }, NOT_LAST)

    expect(sentRequest().message).toMatchObject({
      text: 'Türbreite prüfen',
      trigger: { kind: 'assigned', event_id: eventId, annotation_id: MARK_ID },
    })
  })

  it('runs no turn for a delegation taken back (or delegated anew) since it was queued', async () => {
    const queuedFor = delegationEventId(MARK_ID, new Date('2026-10-13T09:59:00Z'))
    for (const now of [
      { delegatedBy: null, delegatedAt: null },
      { delegatedBy: 'user_2', delegatedAt: new Date('2026-10-13T10:05:00Z') },
    ]) {
      vi.mocked(runHeadlessTurn).mockClear()
      vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, ...now })
      await runAgentWake('org_1', { ...PAYLOAD, trigger: 'assigned', eventId: queuedFor }, NOT_LAST)
      expect(runHeadlessTurn).not.toHaveBeenCalled()
      expect(settleWake).toHaveBeenLastCalledWith('org_1', WAKE_ID, { status: 'suppressed', reason: 'taken back' })
    }
  })
})

describe('a wake taken back while its turn was starting', () => {
  const stops = () => vi.mocked(enqueueJob).mock.calls.map(([job]) => job)
  const settledMeanwhileAs = (now: AgentWakeRow | null) => {
    vi.mocked(settleWake).mockResolvedValue(false)
    vi.mocked(findWake).mockResolvedValueOnce(WAKE).mockResolvedValue(now)
  }

  it.each([
    ['taken back', { ...WAKE, status: 'suppressed' } as AgentWakeRow],
    ['deleted with its mark', null],
  ])('stops the turn that runs when the wake was %s', async (_how, now) => {
    settledMeanwhileAs(now)

    await expect(runAgentWake('org_1', PAYLOAD, NOT_LAST)).resolves.toMatchObject({ done: true })

    expect(stops()).toEqual([expect.objectContaining({ kind: AGENT_WAKE_STOP_JOB, organizationId: 'org_1', payload: expect.objectContaining({ wakeId: WAKE_ID }) })])
  })

  it('stops nothing when the turn itself had ended by then', async () => {
    settledMeanwhileAs({ ...WAKE, status: 'answered' } as AgentWakeRow)

    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(stops()).toEqual([])
  })
})

describe('what the socket answers', () => {
  it('busy: waits without spending an attempt, longer each time, under the same id', async () => {
    vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'busy' })
    const before = Date.now()

    const result = await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(result.done).toBe(false)
    expect(result.payload).toEqual({ ...PAYLOAD, waits: 1 })
    expect(result.notBefore?.getTime()).toBeGreaterThanOrEqual(before + waitAfter(0))
    expect(waitAfter(3)).toBeGreaterThan(waitAfter(0))
    expect(settleWake).not.toHaveBeenCalled()
  })

  it('busy past the last wait: gives up, and says so on the row', async () => {
    vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'busy' })

    const result = await runAgentWake('org_1', { ...PAYLOAD, waits: MAX_WAKE_WAITS }, NOT_LAST)

    expect(result.done).toBe(true)
    expect(settleWake).toHaveBeenCalledWith('org_1', WAKE_ID, { status: 'failed', reason: expect.stringMatching(/^gave up waiting/) })
  })

  it('duplicate_turn: that turn ran or runs, the wake is done', async () => {
    vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'duplicate' })

    await expect(runAgentWake('org_1', PAYLOAD, NOT_LAST)).resolves.toMatchObject({ done: true })
    expect(settleWake).toHaveBeenCalledWith('org_1', WAKE_ID, { status: 'started' })
  })

  it('a refused turn is recorded as refused, with the reason, in the audit trail too', async () => {
    vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'refused', reason: 'Budget erschöpft.' })

    await expect(runAgentWake('org_1', PAYLOAD, NOT_LAST)).resolves.toMatchObject({ done: true })
    expect(settleWake).toHaveBeenCalledWith('org_1', WAKE_ID, { status: 'refused', reason: 'Budget erschöpft.' })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'agent.wake.ended', metadata: expect.objectContaining({ outcome: 'refused' }) })
    )
  })

  it('a rejected envelope is retried by the queue, and recorded on the last attempt', async () => {
    vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'rejected', code: 'auth_expired', message: null })

    await expect(runAgentWake('org_1', PAYLOAD, NOT_LAST)).rejects.toThrow(/auth_expired/)
    expect(settleWake).not.toHaveBeenCalled()

    await expect(runAgentWake('org_1', PAYLOAD, { last: true })).resolves.toMatchObject({ done: true })
    expect(settleWake).toHaveBeenCalledWith('org_1', WAKE_ID, { status: 'failed', reason: 'rejected: auth_expired' })
  })
})

describe('asked again when the job runs', () => {
  it('the person’s spent budget refuses the wake before any socket opens', async () => {
    vi.mocked(resolveTurnContext).mockRejectedValue(new TurnBudgetExhaustedError('user'))

    await expect(runAgentWake('org_1', PAYLOAD, NOT_LAST)).resolves.toMatchObject({ done: true })
    expect(runHeadlessTurn).not.toHaveBeenCalled()
    expect(settleWake).toHaveBeenCalledWith('org_1', WAKE_ID, { status: 'refused', reason: expect.stringMatching(/^budget: /) })
  })

  it('a person who may no longer write the document wakes nothing', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new ForbiddenError())

    await runAgentWake('org_1', PAYLOAD, NOT_LAST)
    expect(runHeadlessTurn).not.toHaveBeenCalled()
    expect(settleWake).toHaveBeenCalledWith('org_1', WAKE_ID, { status: 'suppressed', reason: expect.stringMatching(/write/) })
  })

  it('a person who left, or a switch turned off since, wakes nothing', async () => {
    vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValueOnce(null)
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)
    vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValueOnce({ ...SESSION, featureFlags: [] })
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(runHeadlessTurn).not.toHaveBeenCalled()
    expect(vi.mocked(settleWake).mock.calls.map((call) => call[2])).toEqual([
      { status: 'suppressed', reason: 'the person is no longer a member' },
      { status: 'suppressed', reason: 'agent-thread-replies is off for the organization' },
    ])
  })

  it('the caps hold at claim too, counting only the wakes recorded ahead of this one', async () => {
    vi.mocked(countWakes).mockImplementation(async (_db, query) => (query.actorUserId ? 50 : 0))

    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(runHeadlessTurn).not.toHaveBeenCalled()
    expect(settleWake).toHaveBeenCalledWith('org_1', WAKE_ID, { status: 'suppressed', reason: 'cap:person-day' })
    expect(countWakes).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ before: { createdAt: WAKE.createdAt, id: WAKE_ID } })
    )
  })

  it('a suppressed wake tells nobody: the person’s own act, a rule or a cap held it', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new ForbiddenError())

    await runAgentWake('org_1', PAYLOAD, NOT_LAST)
    expect(onWakeEnded).not.toHaveBeenCalled()
    expect(handBackDelegation).not.toHaveBeenCalled()
  })

  it('a wake already settled by an earlier run does nothing', async () => {
    vi.mocked(findWake).mockResolvedValue({ ...WAKE, status: 'started' })

    await expect(runAgentWake('org_1', PAYLOAD, NOT_LAST)).resolves.toEqual({ done: true, payload: PAYLOAD })
    expect(resolvePinnedRequesterSessionStrict).not.toHaveBeenCalled()
    expect(runHeadlessTurn).not.toHaveBeenCalled()
  })
})

describe('the audit trail of a wake that started', () => {
  const started = () => vi.mocked(recordAuditEvent).mock.calls.filter(([input]) => input.action === 'agent.wake.started')
  afterEach(() => {
    for (const [input] of vi.mocked(recordAuditEvent).mock.calls) expectRegistered(input)
  })

  it('records the start once, as the person whose act woke the agent, on the mark, its document, project and thread', async () => {
    await runAgentWake('org_1', { ...PAYLOAD, waits: 2 }, NOT_LAST)

    expect(recordAuditEvent).toHaveBeenCalledTimes(1)
    expect(started()[0][0]).toEqual({
      action: 'agent.wake.started',
      organizationId: 'org_1',
      actor: { userId: 'user_anna', email: 'anna@example.at' },
      targetType: 'document_annotation',
      targetId: MARK_ID,
      alsoTargets: [
        { type: 'document', id: DOC_ID },
        { type: 'project', id: 'proj_1' },
        { type: 'conversation', id: THREAD },
      ],
      metadata: { trigger: 'thread_mention', wakeId: WAKE_ID, markNumber: 4, waits: 2 },
    })
  })

  it('records nothing when another run, or the turn’s own end, settled the wake first', async () => {
    vi.mocked(settleWake).mockResolvedValue(false)
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)
    vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'duplicate' })
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('records nothing for a busy thread: the wake has not started', async () => {
    vi.mocked(runHeadlessTurn).mockResolvedValue({ kind: 'busy' })
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('is done when the trail fails', async () => {
    vi.mocked(recordAuditEvent).mockRejectedValueOnce(new Error('WorkOS down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await expect(runAgentWake('org_1', PAYLOAD, NOT_LAST)).resolves.toEqual({ done: true, payload: PAYLOAD })
    await vi.waitFor(() => expect(warn).toHaveBeenCalled())
    warn.mockRestore()
  })
})

describe('a wake that ends without an answer', () => {
  const DELEGATED_AT = new Date('2026-10-13T09:59:00Z')
  const DELEGATION = { ...PAYLOAD, trigger: 'assigned' as const, eventId: delegationEventId(MARK_ID, DELEGATED_AT) }

  it('tells the person who woke the agent why, with the mark it was about', async () => {
    vi.mocked(resolveTurnContext).mockRejectedValue(new TurnBudgetExhaustedError('user'))

    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(onWakeEnded).toHaveBeenCalledTimes(1)
    expect(onWakeEnded).toHaveBeenCalledWith({
      organizationId: 'org_1',
      documentId: DOC_ID,
      annotationId: MARK_ID,
      annotationNumber: 4,
      projectId: 'proj_1',
      actorUserId: 'user_anna',
      trigger: 'thread_mention',
      outcome: 'failed',
      reason: expect.stringMatching(/^budget: /),
      markText: 'Türbreite prüfen',
    })
  })

  it.each([
    ['a refusal', { kind: 'refused', reason: 'The assistant is busy right now. Please send your message again in a moment.' }, 0],
    ['a give-up', { kind: 'busy' }, MAX_WAKE_WAITS],
  ] as const)('tells after %s too', async (_case, outcome, waits) => {
    vi.mocked(runHeadlessTurn).mockResolvedValue(outcome)

    await runAgentWake('org_1', { ...PAYLOAD, waits }, NOT_LAST)

    expect(onWakeEnded).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'failed', reason: expect.any(String) }))
  })

  it('hands a delegated mark back, so it stops reading as the agent’s work', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, delegatedBy: 'user_anna', delegatedAt: DELEGATED_AT })
    vi.mocked(resolveTurnContext).mockRejectedValue(new TurnBudgetExhaustedError('user'))

    await runAgentWake('org_1', DELEGATION, NOT_LAST)

    expect(handBackDelegation).toHaveBeenCalledWith(expect.anything(), 'org_1', MARK_ID, DELEGATED_AT)
    expect(publishToDocumentRoom).toHaveBeenCalledWith(
      DOC_ID,
      expect.objectContaining({ kind: 'annotations.changed', annotationIds: [MARK_ID] })
    )
    expect(onWakeEnded).toHaveBeenCalledWith(expect.objectContaining({ trigger: 'assigned', outcome: 'failed' }))
  })

  it('hands nothing back for a mention, and still tells when the hand-back fails', async () => {
    vi.mocked(resolveTurnContext).mockRejectedValue(new TurnBudgetExhaustedError('user'))
    await runAgentWake('org_1', PAYLOAD, NOT_LAST)
    expect(handBackDelegation).not.toHaveBeenCalled()

    vi.mocked(onWakeEnded).mockClear()
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, delegatedBy: 'user_anna', delegatedAt: DELEGATED_AT })
    vi.mocked(handBackDelegation).mockRejectedValue(new Error('database down'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(runAgentWake('org_1', DELEGATION, NOT_LAST)).resolves.toMatchObject({ done: true })
    expect(onWakeEnded).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('tells nobody and records nothing when another end settled the wake first', async () => {
    vi.mocked(settleWake).mockResolvedValue(false)
    vi.mocked(resolveTurnContext).mockRejectedValue(new TurnBudgetExhaustedError('user'))

    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(onWakeEnded).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})

describe('the audit trail of a wake the job ended', () => {
  const DELEGATED_AT = new Date('2026-10-13T09:59:00Z')
  const DELEGATION = { ...PAYLOAD, trigger: 'assigned' as const, eventId: delegationEventId(MARK_ID, DELEGATED_AT) }
  const audited = () => vi.mocked(recordAuditEvent).mock.calls.map(([input]) => input)
  afterEach(() => {
    for (const [input] of vi.mocked(recordAuditEvent).mock.calls) expectRegistered(input)
  })

  it('records a refusal once as agent.wake.ended, like a turn’s end, with the class of its reason', async () => {
    vi.mocked(resolveTurnContext).mockRejectedValue(new TurnBudgetExhaustedError('user'))

    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(audited()).toEqual([
      {
        action: 'agent.wake.ended',
        organizationId: 'org_1',
        actor: { userId: 'user_anna', email: 'anna@example.at' },
        targetType: 'document_annotation',
        targetId: MARK_ID,
        alsoTargets: [
          { type: 'document', id: DOC_ID },
          { type: 'project', id: 'proj_1' },
          { type: 'conversation', id: THREAD },
        ],
        metadata: {
          trigger: 'thread_mention',
          wakeId: WAKE_ID,
          outcome: 'refused',
          turnOutcome: null,
          reason: expect.stringMatching(/^budget: /),
          reasonKind: 'budget',
          handedBack: false,
          markNumber: 4,
        },
      },
    ])
  })

  it.each([
    ['a give-up', { kind: 'busy' }, MAX_WAKE_WAITS, 'failed', 'busy'],
    ['a refusal at the socket', { kind: 'refused', reason: 'Send your message again in a moment.' }, 0, 'refused', 'busy'],
    ['a rejected message', { kind: 'rejected', code: 'bad_request', message: null }, 0, 'failed', 'error'],
  ] as const)('records %s with its outcome and class', async (_case, outcome, waits, recorded, reasonKind) => {
    vi.mocked(runHeadlessTurn).mockResolvedValue(outcome)

    await runAgentWake('org_1', { ...PAYLOAD, waits }, NOT_LAST)

    expect(audited()).toHaveLength(1)
    expect(audited()[0]).toMatchObject({ action: 'agent.wake.ended', metadata: { outcome: recorded, reasonKind } })
  })

  it('says the delegation went back with it, and not when the hand-back failed', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, delegatedBy: 'user_anna', delegatedAt: DELEGATED_AT })
    vi.mocked(resolveTurnContext).mockRejectedValue(new TurnBudgetExhaustedError('user'))
    await runAgentWake('org_1', DELEGATION, NOT_LAST)
    expect(audited()[0].metadata).toMatchObject({ trigger: 'assigned', handedBack: true })

    vi.mocked(recordAuditEvent).mockClear()
    vi.mocked(handBackDelegation).mockRejectedValue(new Error('database down'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await runAgentWake('org_1', DELEGATION, NOT_LAST)
    log.mockRestore()
    expect(audited()).toHaveLength(1)
    expect(audited()[0].metadata).toMatchObject({ handedBack: false })
  })

  it('keeps agent.wake.suppressed for a wake held before the agent was asked', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new ForbiddenError())

    await runAgentWake('org_1', PAYLOAD, NOT_LAST)

    expect(audited().map((input) => input.action)).toEqual(['agent.wake.suppressed'])
    expect(audited()[0].metadata).toMatchObject({ status: 'suppressed', stage: 'claim' })
  })
})
