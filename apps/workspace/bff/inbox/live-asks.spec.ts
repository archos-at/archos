// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { InboxItemView, InboxProposalAsk } from './types'

const ask = (sameAs: string): InboxProposalAsk => ({ operation: null, service: null, names: ['A.pdf'], more: 0, to: 'Pläne', words: null, turn: null, sameAs })
const readProposalAsks = vi.fn(async (_session: AuthorizedSession, ids: readonly string[]) => new Map(ids.map((id) => [id, id === 'unreadable' ? null : ask('one')])))
vi.mock('./proposal-asks', () => ({ readProposalAsks }))

const { withProposalAsks } = await import('./live-asks')

const session = { organizationId: 'org_1', userId: 'user_1' } as AuthorizedSession
const view = (over: Partial<InboxItemView>): InboxItemView =>
  ({ id: 'r', type: 'agent.proposal_waiting', anchorId: 'p1', href: '/app/chat?session=c1', matterKey: 'conversation:c1', ...over }) as InboxItemView

beforeEach(() => {
  readProposalAsks.mockClear()
})

describe('withProposalAsks', () => {
  it('says what each proposal asks, and makes the same change from two chats one matter', async () => {
    const [first, second] = await withProposalAsks(session, [view({ anchorId: 'p1' }), view({ anchorId: 'p2', matterKey: 'conversation:c2' })])
    expect(first.proposal).toEqual(ask('one'))
    expect(second.matterKey).toBe(first.matterKey)
  })

  it('leaves a proposal it cannot read as it was', async () => {
    const [item] = await withProposalAsks(session, [view({ anchorId: 'unreadable' })])
    expect(item).toEqual(view({ anchorId: 'unreadable' }))
  })

  it('reads nothing where no proposal waits or its place is hidden from the reader', async () => {
    await withProposalAsks(session, [view({ type: 'mention.requested' }), view({ href: null })])
    expect(readProposalAsks).not.toHaveBeenCalled()
  })
})
