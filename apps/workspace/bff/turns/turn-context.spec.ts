/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/conversation-context', () => ({ resolveConversationScope: vi.fn() }))
vi.mock('@/lib/project-profile/prompt-view', () => ({ loadProjectFederalState: vi.fn(async () => null) }))
vi.mock('@/lib/workos/feature-flags', () => ({ isMemoryReflectionEnabled: vi.fn(async () => false) }))
vi.mock('@/lib/organizations/service', () => ({ isWebSearchEnabledForOrg: vi.fn(async () => true) }))
vi.mock('@/lib/model-config/service', () => ({ getEffectiveModelOverrides: vi.fn(async () => ({})) }))
vi.mock('@/lib/budgets/service', () => ({ getBudgetStatus: vi.fn(async () => null) }))
vi.mock('@/lib/budgets/budget-events', () => ({ announceBudgetBlocked: vi.fn() }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { resolveConversationScope } from '@/lib/conversation-context'
import { resolveTurnContext } from './turn-context'

const session = { organizationId: 'org_1', userId: 'user_1', email: 'a@x.at', name: 'A' } as AuthorizedSession
const OWN = { collection: 'personal_org_1__user_1', shelf: 'personal' as const }

beforeEach(() => {
  vi.mocked(resolveConversationScope).mockReset().mockResolvedValue({ shelves: [OWN], projectId: null } as never)
})

describe('resolveTurnContext', () => {
  it('asks the scope for everything the caller asked, and signs what it answers', async () => {
    const context = await resolveTurnContext(session, { kind: 'external', ownShelf: true })

    expect(resolveConversationScope).toHaveBeenCalledWith(session, { kind: 'external', ownShelf: true }, { withoutShelves: false })
    expect(context).toMatchObject({ scope: [OWN.collection], scopedCollections: [OWN], contextKind: 'external' })
  })

  it('is a chat where the caller names no kind, and leaves the shelves out where it is told to', async () => {
    const context = await resolveTurnContext(session, { conversationId: 's_1', shelves: false })

    expect(resolveConversationScope).toHaveBeenCalledWith(session, { conversationId: 's_1', kind: 'chat' }, { withoutShelves: true })
    expect(context.contextKind).toBeUndefined()
  })
})
