/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/api/internal-envelope', () => ({ requirePinnedSession: vi.fn() }))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))
vi.mock('./repository', () => ({ findConversationInOrg: vi.fn() }))
vi.mock('./service', () => ({ listConversationMessages: vi.fn() }))
vi.mock('./messages-for-agent', () => ({ agentMessagesQuery: vi.fn((query) => query), messagesForAgent: vi.fn((page) => page) }))

import { ForbiddenError } from '@/lib/api/errors'
import { requirePinnedSession } from '@/lib/api/internal-envelope'
import { getTenantContext } from '@/lib/db/tenant-context'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { requireResourceAccess } from '@/lib/sharing/access'
import { earlierMessages } from './earlier-messages'
import { findConversationInOrg } from './repository'
import { listConversationMessages } from './service'

const context = { organizationId: 'org-1', userId: 'user-1', conversationId: 'conv-1' } as VerifiedRequestContext
const session = { userId: 'user-1', organizationId: 'org-1' }

const message = (id: string, role: string, content: string, messageType = 'agent_response') => ({
  id, role, content, messageType, authorName: role === 'user' ? 'Anna' : null,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requirePinnedSession).mockResolvedValue(session as never)
  vi.mocked(requireResourceAccess).mockResolvedValue({} as never)
  vi.mocked(findConversationInOrg).mockResolvedValue({ id: 'conv-1', deletedAt: null } as never)
  vi.mocked(listConversationMessages).mockResolvedValue({
    messages: [
      message('m1', 'user', 'Fluchtweg?', 'user'),
      message('m2', 'assistant', 'Höchstens 40 m.'),
      message('m3', 'assistant', 'Verbindung verloren', 'error'),
      message('m4', 'user', 'Und in GK 5?', 'user'),
    ],
    nextCursor: 'm1',
  } as never)
})

describe('earlierMessages', () => {
  it('answers what people and the agent said before the question, without notices', async () => {
    expect(await earlierMessages(context, 'conv-1', 'm4')).toEqual({
      messages: [
        { role: 'user', text: 'Fluchtweg?', author: 'Anna' },
        { role: 'assistant', text: 'Höchstens 40 m.', author: null },
      ],
      more: true,
    })
  })

  it('reads as the person who asks, and only what they may open now', async () => {
    let scope: unknown
    vi.mocked(requireResourceAccess).mockImplementation(async () => {
      scope = getTenantContext()
      throw new ForbiddenError()
    })
    await expect(earlierMessages(context, 'conv-1')).rejects.toThrow(ForbiddenError)
    expect(scope).toMatchObject({ kind: 'tenant', organizationId: 'org-1', userId: 'user-1' })
    expect(listConversationMessages).not.toHaveBeenCalled()
  })

  it.each([null, { id: 'conv-1', deletedAt: new Date() }])('holds nothing for a conversation not stored or deleted', async (row) => {
    vi.mocked(findConversationInOrg).mockResolvedValue(row as never)
    expect(await earlierMessages(context, 'conv-1')).toEqual({ messages: [], more: false })
    expect(listConversationMessages).not.toHaveBeenCalled()
  })
})
