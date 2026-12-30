/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/conversations/service', () => ({
  persistInternalConversationMessages: vi.fn(),
}))

vi.mock('@/lib/conversations/earlier-messages', () => ({ earlierMessages: vi.fn() }))

vi.mock('@/lib/conversations/savable-conversation', () => ({ requireAskerMayStillSave: vi.fn() }))

import { ConversationDeletedError, ConversationNotCreatedError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { FINISHED_ANSWER_CONTEXT_MAX_AGE_MS } from '@/lib/api/internal-envelope'
import { earlierMessages } from '@/lib/conversations/earlier-messages'
import { requireAskerMayStillSave } from '@/lib/conversations/savable-conversation'
import { buildRequestContextEnvelopeHeaders, REQUEST_CONTEXT_MAX_AGE_MS, type RequestContextInput } from '@/lib/request-context'
import { persistInternalConversationMessages } from '@/lib/conversations/service'
import { getTenantContext } from '@/lib/db/tenant-context'
import { GET, POST } from './route'

const DEV_DEFAULT_TOKEN = 'grid-internal-dev-token'
const REAL_TOKEN = 'a-real-secret-token'
const CONVERSATION_ID = 'conv-1'

const makeRequest = (body: unknown, token?: string, envelope: Record<string, string> = {}) =>
  new Request(`https://example.test/api/internal/conversations/${CONVERSATION_ID}/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-internal-token': token } : {}),
      ...envelope,
    },
    body: JSON.stringify(body),
  })

const routeContext = { params: Promise.resolve({ id: CONVERSATION_ID }) }

const validPayload = {
  organizationId: 'org-1',
  id: '11111111-1111-4111-8111-111111111111',
  role: 'assistant',
  content: 'Here is your finished answer.',
  messageType: 'agent_response',
  metadata: { sources: [] },
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('POST /api/internal/conversations/[id]/messages', () => {
  it('refuses the well-known dev default token outside dev environments (503)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', DEV_DEFAULT_TOKEN)
    vi.stubEnv('APP_ENV', 'production')
    vi.stubEnv('NODE_ENV', 'production')

    const response = await POST(makeRequest(validPayload, DEV_DEFAULT_TOKEN), routeContext)

    expect(response.status).toBe(503)
    expect(persistInternalConversationMessages).not.toHaveBeenCalled()
  })

  it('persists the assistant message with a valid token, org-scoped (201)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    let scope: unknown
    vi.mocked(persistInternalConversationMessages).mockImplementation(async () => {
      scope = getTenantContext()
      return [{ id: validPayload.id } as never]
    })

    const response = await POST(makeRequest(validPayload, REAL_TOKEN), routeContext)

    expect(response.status).toBe(201)
    expect(scope).toEqual({ kind: 'tenant', organizationId: 'org-1', userId: null, systemReader: 'agent-host' })
    const body = await response.json()
    expect(body.messages).toHaveLength(1)
    expect(persistInternalConversationMessages).toHaveBeenCalledWith('org-1', CONVERSATION_ID, [
      expect.objectContaining({
        id: validPayload.id,
        role: 'assistant',
        content: 'Here is your finished answer.',
        messageType: 'agent_response',
      }),
    ])
    expect(vi.mocked(persistInternalConversationMessages).mock.calls[0][2][0]).not.toHaveProperty(
      'organizationId'
    )
  })

  it('is idempotent: onConflictDoNothing means a replayed id no-ops (empty result, still 201)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(persistInternalConversationMessages).mockResolvedValue([])

    const response = await POST(makeRequest(validPayload, REAL_TOKEN), routeContext)

    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.messages).toEqual([])
  })

  it('maps a cross-org / unknown conversation to 404 (no token bypass of tenancy)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(persistInternalConversationMessages).mockRejectedValue(new NotFoundError())

    const response = await POST(makeRequest(validPayload, REAL_TOKEN), routeContext)

    expect(response.status).toBe(404)
  })

  describe('with the envelope of the person who asked', () => {
    const signed = (overrides: RequestContextInput = {}, secret = REAL_TOKEN) =>
      buildRequestContextEnvelopeHeaders(
        { organizationId: 'org-1', userId: 'user-1', conversationId: CONVERSATION_ID, issuedAt: Date.now(), contextTransport: 'bff', ...overrides },
        secret,
      )
    const post = (envelope: Record<string, string>) => POST(makeRequest(validPayload, REAL_TOKEN, envelope), routeContext)

    beforeEach(() => {
      vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
      vi.mocked(persistInternalConversationMessages).mockResolvedValue([])
      vi.mocked(requireAskerMayStillSave).mockResolvedValue(undefined)
    })

    it('checks that person before it writes', async () => {
      expect((await post(signed())).status).toBe(201)
      expect(requireAskerMayStillSave).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 'org-1', userId: 'user-1' }),
        CONVERSATION_ID,
      )
    })

    it.each([
      [new ConversationNotCreatedError(), 404, 'CONVERSATION_NOT_CREATED'],
      [new ConversationDeletedError(), 410, 'CONVERSATION_DELETED'],
      [new ForbiddenError(), 403, 'FORBIDDEN'],
      [new Error('WorkOS 503'), 500, 'INTERNAL'],
    ])('writes nothing and says why: %s', async (failure, status, code) => {
      vi.mocked(requireAskerMayStillSave).mockRejectedValue(failure)
      const response = await post(signed())
      expect(response.status).toBe(status)
      expect(await response.json()).toMatchObject({ code })
      expect(persistInternalConversationMessages).not.toHaveBeenCalled()
    })

    it('takes an envelope that aged while the answer was written, but not one of another secret, office or chat', async () => {
      expect((await post(signed({ issuedAt: Date.now() - REQUEST_CONTEXT_MAX_AGE_MS - 60_000 }))).status).toBe(201)
      vi.mocked(persistInternalConversationMessages).mockClear()
      expect((await post(signed({ issuedAt: Date.now() - FINISHED_ANSWER_CONTEXT_MAX_AGE_MS - 60_000 }))).status).toBe(401)
      expect((await post(signed({}, 'another-secret'))).status).toBe(401)
      expect((await post(signed({ organizationId: 'org-2' }))).status).toBe(400)
      expect((await post(signed({ conversationId: 'conv-2' }))).status).toBe(400)
      expect(persistInternalConversationMessages).not.toHaveBeenCalled()
    })
  })

  it('still takes a save without an envelope: background jobs, and a host from before it was sent', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(persistInternalConversationMessages).mockResolvedValue([])
    expect((await POST(makeRequest(validPayload, REAL_TOKEN), routeContext)).status).toBe(201)
    expect(requireAskerMayStillSave).not.toHaveBeenCalled()
  })

  it('rejects a body missing the organizationId (400)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    const { organizationId: _omit, ...withoutOrg } = validPayload

    const response = await POST(makeRequest(withoutOrg, REAL_TOKEN), routeContext)

    expect(response.status).toBe(400)
    expect(persistInternalConversationMessages).not.toHaveBeenCalled()
  })
})

describe('GET /api/internal/conversations/[id]/messages', () => {
  const read = (envelope: Record<string, string>) =>
    GET(
      new Request(`https://example.test/api/internal/conversations/${CONVERSATION_ID}/messages?before=q-1`, {
        headers: { 'x-internal-token': REAL_TOKEN, ...envelope },
      }),
      routeContext,
    )
  const signed = (overrides: RequestContextInput = {}) =>
    buildRequestContextEnvelopeHeaders(
      { organizationId: 'org-1', userId: 'user-1', conversationId: CONVERSATION_ID, issuedAt: Date.now(), contextTransport: 'bff', ...overrides },
      REAL_TOKEN,
    )

  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(earlierMessages).mockResolvedValue({ messages: [], more: false })
  })

  it('answers what was said before the question, as the person who asks', async () => {
    const response = await read(signed())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ messages: [], more: false })
    expect(earlierMessages).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', userId: 'user-1' }),
      CONVERSATION_ID,
      'q-1',
    )
  })

  it('reads nothing without a signed turn, or for another conversation than the turn’s', async () => {
    expect((await read({})).status).toBe(401)
    expect((await read(signed({ conversationId: 'conv-2' }))).status).toBe(400)
    expect((await read(signed({ conversationId: undefined }))).status).toBe(400)
    expect(earlierMessages).not.toHaveBeenCalled()
  })
})
