/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const isOwner = { value: false }

vi.mock('@/lib/auth/session', () => ({
  getUserSession: vi.fn().mockResolvedValue({ userId: 'user_1', organizationId: 'org_1' }),
}))

vi.mock('@/lib/authz/platform', () => {
  class PlatformAccessDeniedError extends Error {
    readonly status = 403
  }
  return {
    PlatformAccessDeniedError,
    requirePlatformPermission: vi.fn().mockImplementation(async () => {
      if (!isOwner.value) throw new PlatformAccessDeniedError()
    }),
  }
})

vi.mock('@/lib/profiler/service', () => ({
  listProfiledConversations: vi.fn().mockResolvedValue({
    capped: false,
    conversations: [
      {
        conversationId: 'conv_1',
        organizationId: 'org_1',
        organizationName: 'Bauwerk GmbH',
        title: 'Bauantrag Wien',
        turnCount: 2,
        totalDurationMs: 4200,
        lastActiveAt: '2026-01-01T00:00:02.000Z',
      },
    ],
  }),
  getConversationTimeline: vi.fn().mockResolvedValue({
    conversationId: 'conv_1',
    turns: [],
    totalTurns: 80,
    capped: true,
  }),
}))

import { GET as listConversations } from './route'
import { listProfiledConversations } from '@/lib/profiler/service'

const listRequest = (query = ''): Request =>
  new Request(`http://localhost/api/platform/profiler/conversations${query}`)

describe('GET /api/platform/profiler/conversations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isOwner.value = false
  })

  it('passes a trimmed search query through, and none for a blank one', async () => {
    isOwner.value = true
    await listConversations(listRequest('?from=2026-09-01&to=2026-09-30&q=%20100%25%20'))
    expect(listProfiledConversations).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-09-01' }),
      { query: '100%', conversationId: undefined }
    )
    await listConversations(listRequest('?from=2026-09-01&to=2026-09-30&q=%20%20'))
    expect(listProfiledConversations).toHaveBeenLastCalledWith(expect.anything(), {
      query: undefined,
      conversationId: undefined,
    })
  })

  it('passes the scope and the selected conversation through', async () => {
    isOwner.value = true
    await listConversations(
      listRequest(
        '?from=2026-09-01&to=2026-09-30&org=org_1&project=1f0c4b7e-6a52-4d8e-9b3a-2c5d7e8f9a01&project=2a1d5c8f-7b63-4e9f-8c4b-3d6e8f9a0b12&conversation=conv_1'
      )
    )
    expect(listProfiledConversations).toHaveBeenLastCalledWith(
      {
        from: '2026-09-01',
        to: '2026-09-30',
        organizationIds: ['org_1'],
        projectIds: ['1f0c4b7e-6a52-4d8e-9b3a-2c5d7e8f9a01', '2a1d5c8f-7b63-4e9f-8c4b-3d6e8f9a0b12'],
      },
      { query: undefined, conversationId: 'conv_1' }
    )
  })

  it('reads the default range when none is given, so older callers keep working', async () => {
    isOwner.value = true
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-09T15:00:00Z'))
    try {
      expect((await listConversations(listRequest())).status).toBe(200)
      expect(listProfiledConversations).toHaveBeenLastCalledWith(
        { from: '2026-09-10', to: '2026-10-09', organizationIds: [], projectIds: [] },
        { query: undefined, conversationId: undefined }
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('answers a bad range with 400 and its code', async () => {
    isOwner.value = true
    const res = await listConversations(listRequest('?from=2026-02-30&to=2026-03-01'))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({
      code: 'BAD_REQUEST',
      details: { param: 'from', error: 'invalid_from' },
    })
    expect(listProfiledConversations).not.toHaveBeenCalled()
  })
})
