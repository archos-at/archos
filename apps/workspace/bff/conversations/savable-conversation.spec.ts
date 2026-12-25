/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({
  findConversationInOrg: vi.fn(),
  findConversationTenancy: vi.fn(),
}))
vi.mock('./deleted-conversations-repository', () => ({ wasConversationDeleted: vi.fn() }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: vi.fn() }))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))

import { isAuthzRefusal, NotFoundError, ResourceRightsLostError, ServiceUnavailableError } from '@/lib/api/errors'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Conversation } from '@/lib/db/schema/conversations'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { requireResourceAccess } from '@/lib/sharing/access'
import { wasConversationDeleted } from './deleted-conversations-repository'
import { findConversationInOrg, findConversationTenancy } from './repository'
import { requireAskerMayStillSave, requireSavableConversation } from './savable-conversation'

const ORG = 'org_1'
const CHAT = 's_chat'
const ROW = { id: CHAT, organizationId: ORG, deletedAt: null } as Conversation
const SESSION = { userId: 'user_1', organizationId: ORG } as AuthorizedSession
const context = { organizationId: ORG, userId: 'user_1' } as VerifiedRequestContext

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(findConversationInOrg).mockResolvedValue(ROW)
  vi.mocked(findConversationTenancy).mockResolvedValue(null)
  vi.mocked(wasConversationDeleted).mockResolvedValue(false)
  vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(SESSION)
})

describe('requireSavableConversation', () => {
  it('is the chat that is there', async () => {
    expect(await requireSavableConversation(ORG, CHAT)).toBe(ROW)
  })

  it('refuses a chat marked deleted, though its row is still there', async () => {
    vi.mocked(findConversationInOrg).mockResolvedValue({ ...ROW, deletedAt: new Date() })
    await expect(requireSavableConversation(ORG, CHAT)).rejects.toMatchObject({ status: 410, code: 'CONVERSATION_DELETED' })
  })

  it('tells an erased chat, one of another office and one not created yet apart', async () => {
    vi.mocked(findConversationInOrg).mockResolvedValue(null)
    await expect(requireSavableConversation(ORG, CHAT)).rejects.toMatchObject({ status: 404, code: 'CONVERSATION_NOT_CREATED' })

    vi.mocked(findConversationTenancy).mockResolvedValue({ organizationId: 'org_2' } as never)
    await expect(requireSavableConversation(ORG, CHAT)).rejects.toBeInstanceOf(NotFoundError)

    vi.mocked(wasConversationDeleted).mockResolvedValue(true)
    await expect(requireSavableConversation(ORG, CHAT)).rejects.toMatchObject({ status: 410, code: 'CONVERSATION_DELETED' })
  })
})

describe('requireAskerMayStillSave', () => {
  it('asks for no more than reading the chat, so a changed role that may still read keeps the answer', async () => {
    await requireAskerMayStillSave(context, CHAT)
    expect(requireResourceAccess).toHaveBeenCalledWith(SESSION, 'conversation', CHAT, 'viewer', { unavailableWhenUnread: true })
  })

  it('refuses who is no longer a member, also while the chat is not created yet', async () => {
    vi.mocked(findConversationInOrg).mockResolvedValue(null)
    vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(null)
    await expect(requireAskerMayStillSave(context, CHAT)).rejects.toMatchObject({ status: 403 })
  })

  it.each([new NotFoundError(), new ResourceRightsLostError('conversation')])('refuses who may no longer open the chat: %s', async (refusal) => {
    vi.mocked(requireResourceAccess).mockRejectedValue(refusal)
    await expect(requireAskerMayStillSave(context, CHAT)).rejects.toBe(refusal)
  })

  it('does not call a failed lookup a refusal', async () => {
    vi.mocked(requireResourceAccess).mockRejectedValueOnce(new ServiceUnavailableError())
    expect(isAuthzRefusal(await requireAskerMayStillSave(context, CHAT).catch((error: unknown) => error))).toBe(false)
    vi.mocked(resolvePinnedRequesterSessionStrict).mockRejectedValue(new Error('WorkOS 503'))
    expect(isAuthzRefusal(await requireAskerMayStillSave(context, CHAT).catch((error: unknown) => error))).toBe(false)
  })
})
