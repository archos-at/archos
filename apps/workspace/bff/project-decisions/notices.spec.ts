import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/inbox/service', () => ({ emitInboxItems: vi.fn(), resolveInboxItemsFor: vi.fn() }))
vi.mock('@/lib/inbox/best-effort', () => ({ bestEffortInbox: (_what: string, _org: string, run: () => Promise<void>) => run() }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn(async () => ({ name: 'Lindengasse' })) }))
vi.mock('./repository', () => ({ countWaitingFor: vi.fn() }))

import { namespaceRoot, translatorFor } from '@/i18n/namespace'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import { emitInboxItems, resolveInboxItemsFor } from '@/lib/inbox/service'
import type { InboxItemView } from '@/lib/inbox/types'
import { onConfirmationAsked, onDecisionAnswered, settleAskedOf } from './notices'
import { countWaitingFor } from './repository'

const DECISION = { id: 'd1', organizationId: 'org', projectId: 'p1', statement: 'Fenster in Holz-Alu', askedUserId: 'nora', createdBy: 'timo' }
const sent = () => vi.mocked(emitInboxItems).mock.calls.flatMap(([items]) => items)
const said = (locale: 'de' | 'en'): string => {
  const [emission] = sent()
  const item = { ...emission, href: '/x', count: 1, actorName: 'Nora', related: null, mentions: [], state: 'unread', subject: 'Lindengasse', variant: emission!.payload?.variant }
  return inboxItemCopy(item as unknown as InboxItemView, translatorFor(collaborationCopy, locale), namespaceRoot(collaborationCopy, locale), locale).title
}

beforeEach(() => vi.clearAllMocks())

describe('being asked to confirm', () => {
  it('is one entry per project, whichever decision came last', async () => {
    await onConfirmationAsked(DECISION, 'timo')
    await onConfirmationAsked({ ...DECISION, id: 'd2' }, 'timo')
    expect(new Set(sent().map((item) => item.groupKey)).size).toBe(1)
    expect(sent()[0]).toMatchObject({ recipientUserId: 'nora', anchorId: null, payload: { excerpt: 'Fenster in Holz-Alu' } })
  })

  it('tells nobody about their own', async () => {
    await onConfirmationAsked(DECISION, 'nora')
    expect(sent()).toEqual([])
  })

  it('settles once nothing waits for the person any more', async () => {
    const scope = { organizationId: 'org', projectId: 'p1' }
    vi.mocked(countWaitingFor).mockResolvedValueOnce(2).mockResolvedValueOnce(0)
    await settleAskedOf(scope, 'nora')
    expect(resolveInboxItemsFor).not.toHaveBeenCalled()
    await onConfirmationAsked(DECISION, 'timo')
    await settleAskedOf(scope, 'nora')
    expect(resolveInboxItemsFor).toHaveBeenCalledWith([{ organizationId: 'org', recipientUserId: 'nora', groupKey: sent()[0]!.groupKey }])
  })
})

describe('what the author hears', () => {
  it.each(['confirmed', 'passed_on', 'denied'] as const)('says that it was %s', async (outcome) => {
    await onDecisionAnswered(DECISION, outcome, 'nora')
    expect(sent()[0]).toMatchObject({ recipientUserId: 'timo', anchorId: 'd1', payload: { variant: outcome } })
    expect([said('de'), said('en')]).toMatchSnapshot()
  })
})
