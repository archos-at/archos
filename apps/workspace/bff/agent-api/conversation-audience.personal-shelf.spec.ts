/**
 * @vitest-environment node
 *
 * Reading another chat that read its owner's shelf (ADR-0193): only a turn
 * that may itself draw on that same person's shelf reads it, and the read is
 * then admitted like a shelf read; every other read is refused.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => ({})) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('@/lib/conversations/restricted-use-repository', () => ({ readConversationAudience: vi.fn() }))
vi.mock('@/lib/conversations/cross-project-use', () => ({ drewOnOtherProjects: vi.fn(async () => false) }))
vi.mock('@/lib/cross-project/audience-reach', () => ({ audienceReachAmong: vi.fn() }))
vi.mock('@/lib/authz/folder-access-repository', () => ({ listProjectFolderTree: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({}))
vi.mock('./operation-targets', async (original) => ({
  ...(await original<typeof import('./operation-targets')>()),
  placesOf: vi.fn(async () => [{ projectId: null, conversationId: 's_other' }]),
}))
vi.mock('@/lib/conversations/personal-use', () => ({
  personalUseOf: vi.fn(async () => ({ ownerId: 'user_me', shelf: true, connectors: false })),
}))

import { personalUseOf } from '@/lib/conversations/personal-use'
import { placesOf } from './operation-targets'
import { READ_REFUSALS, judgeWorkspaceRead, shelfUseSinceJudged, type ConversationAudience } from './conversation-audience'
import type { AgentPrincipal } from './principal'

const allowing = { kind: 'chat', organizationId: 'org_1', userId: 'user_me', conversationId: 's_mine', may: { personalShelf: true } }
const principalOf = (userId: string, decision: unknown): AgentPrincipal =>
  ({ session: { organizationId: 'org_1', userId }, conversationId: 's_mine', projectId: null, decision }) as unknown as AgentPrincipal
const audience = { workspaceRead: 'all', solo: true } as ConversationAudience
const READ_OTHER = { path: '/api/conversations/[id]/messages' as const }
const judge = (principal: AgentPrincipal) =>
  judgeWorkspaceRead(principal, audience, READ_OTHER as never, { params: { id: 's_other' } }, undefined, async () => [])

beforeEach(() => vi.clearAllMocks())

describe('reading a chat that read Meine Ablage', () => {
  it('is a shelf read for its owner in a turn that may draw on the shelf, admitted by the gate', async () => {
    expect(await judge(principalOf('user_me', allowing))).toMatchObject({ personalShelf: true })
  })

  it('is refused for anyone else, and for the owner in a turn that may not draw on the shelf', async () => {
    expect(await judge(principalOf('user_ina', { ...allowing, userId: 'user_ina' }))).toEqual({ refusal: READ_REFUSALS.personalShelf })
    expect(await judge(principalOf('user_me', { ...allowing, may: { personalShelf: false } }))).toEqual({
      refusal: READ_REFUSALS.personalShelf,
    })
    expect(await judge(principalOf('user_me', null))).toEqual({ refusal: READ_REFUSALS.personalShelf })
  })

  it('is an ordinary read of a chat that never used the shelf', async () => {
    vi.mocked(personalUseOf).mockResolvedValueOnce(null)
    expect(await judge(principalOf('user_ina', null))).toMatchObject({ personalShelf: false })
  })
})

describe('reading a chat that read from a connector', () => {
  it('is refused from another chat, its owner’s own included, though they may draw on the shelf there', async () => {
    vi.mocked(personalUseOf).mockResolvedValueOnce({ ownerId: 'user_me', shelf: true, connectors: true })
    expect(await judge(principalOf('user_me', allowing))).toEqual({ refusal: READ_REFUSALS.connectors })
  })

  it('looks at nothing for the chat the turn itself runs in', async () => {
    vi.mocked(placesOf).mockResolvedValueOnce([{ projectId: null, conversationId: 's_mine' }] as never)
    expect(await judge(principalOf('user_me', allowing))).toMatchObject({ personalShelf: false })
    expect(personalUseOf).not.toHaveBeenCalled()
  })
})

describe('a chat that starts drawing on its owner’s shelf while it is read', () => {
  const since = (principal: AgentPrincipal) => shelfUseSinceJudged(principal, READ_OTHER as never, { params: { id: 's_other' } })

  it('lets the read stand while the other chat still has not used the shelf', async () => {
    vi.mocked(personalUseOf).mockResolvedValueOnce(null)
    expect(await since(principalOf('user_ina', null))).toBeNull()
  })

  it('withholds what was read once the other chat has used it, unless the turn may draw on that shelf', async () => {
    expect(await since(principalOf('user_ina', null))).toEqual({ refusal: READ_REFUSALS.personalShelf })
    expect(await since(principalOf('user_me', allowing))).toEqual({ ownerShelf: true })
  })

  it('withholds the read when the chat it named is gone by then', async () => {
    vi.mocked(placesOf).mockResolvedValueOnce([null])
    expect(await since(principalOf('user_ina', null))).toEqual({ refusal: READ_REFUSALS.unknown })
  })

  it('looks at nothing for a read that names no place', async () => {
    expect(await shelfUseSinceJudged(principalOf('user_ina', null), { path: '/api/projects' } as never, {})).toBeNull()
    expect(personalUseOf).not.toHaveBeenCalled()
  })
})
