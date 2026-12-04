import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

vi.mock('server-only', () => ({}))
const review = vi.hoisted(() => ({ findReview: vi.fn() }))
vi.mock('@/lib/drawing-reviews/repository', () => review)
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: vi.fn(async () => new Map([['user_anna', { userId: 'user_anna', name: 'Anna Berger' }]])),
}))
vi.mock('@/lib/documents/may-open', () => ({ mayOpenDocument: vi.fn(async (_s: unknown, _d: unknown, ids: string[]) => new Set(ids)) }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCollaborationEnabled: () => true }))

import { keepMentions, newlyMentioned } from './mentions'

const session = { organizationId: 'org_1', userId: 'user_miriam' } as AuthorizedSession
const doc = { id: 'doc_1' } as Parameters<typeof keepMentions>[1]
const text = 'Check @Anna Berger and @Lena Gruber'
const mentions = [
  { targetId: 'user_anna', display: 'Anna Berger' },
  { targetId: 'guest_lena', display: 'Lena Gruber' },
]

describe('a mention of someone outside the office', () => {
  beforeEach(() => {
    review.findReview.mockResolvedValue({
      closedAt: null,
      people: [{ personId: 'guest_lena', name: 'Lena Gruber', external: true }],
    })
  })

  it('stands when the item is shown to that guest of the open round', async () => {
    const kept = await keepMentions(session, doc, text, mentions, { agent: false, sharedWith: ['guest_lena'] })
    expect(kept.map((mention) => mention.targetId)).toEqual(['user_anna', 'guest_lena'])
  })

  it('is dropped while the item stays in the office, or once the round is closed', async () => {
    const office = await keepMentions(session, doc, text, mentions, { agent: false })
    expect(office.map((mention) => mention.targetId)).toEqual(['user_anna'])
    review.findReview.mockResolvedValue({ closedAt: new Date(), people: [{ personId: 'guest_lena', name: 'Lena Gruber', external: true }] })
    const closed = await keepMentions(session, doc, text, mentions, { agent: false, sharedWith: ['*'] })
    expect(closed.map((mention) => mention.targetId)).toEqual(['user_anna'])
  })

  it('tells no guest through the inbox: their link shows them', () => {
    expect(newlyMentioned(mentions, [], 'user_miriam')).toEqual(['user_anna'])
  })
})
