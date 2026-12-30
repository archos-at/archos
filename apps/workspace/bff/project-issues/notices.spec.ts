import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/inbox/service', () => ({
  emitInboxItems: vi.fn(),
  resolveInboxItemsAnchoredOn: vi.fn(),
  rewriteInboxPayloadsAnchoredOn: vi.fn(),
}))
vi.mock('@/lib/inbox/best-effort', () => ({ bestEffortInbox: (_what: string, _org: string, run: () => Promise<void>) => run() }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn(async () => ({ name: 'Lindengasse' })) }))

import { namespaceRoot, translatorFor } from '@/i18n/namespace'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import { emitInboxItems, rewriteInboxPayloadsAnchoredOn } from '@/lib/inbox/service'
import type { InboxItemView } from '@/lib/inbox/types'
import { onIssueClosed, onIssueHeld, onIssueReplied, onIssueReworded } from './notices'

const ISSUE = { id: 'i1', organizationId: 'org', projectId: 'p1', number: 4, body: 'Fluchtweg kürzen', dueOn: '2027-01-15', createdBy: 'anna' }

const saidTo = (locale: 'de' | 'en'): string => {
  const [emission] = vi.mocked(emitInboxItems).mock.calls[0]![0]
  const item = { ...emission, href: '/x', count: 1, actorName: 'Bert', related: null, mentions: [], state: 'unread', subject: 'Lindengasse', variant: emission!.payload?.variant }
  return inboxItemCopy(item as unknown as InboxItemView, translatorFor(collaborationCopy, locale), namespaceRoot(collaborationCopy, locale), locale).title
}

beforeEach(() => vi.clearAllMocks())

describe('what the person who handed a point over hears', () => {
  it.each([
    ['resolved', 'Bert hat einen offenen Punkt erledigt, den Sie übergeben haben', 'Bert resolved an open point you handed over'],
    ['dismissed', 'Bert hat einen offenen Punkt verworfen, den Sie übergeben haben', 'Bert dismissed an open point you handed over'],
  ] as const)('names that it was %s', async (as, german, english) => {
    await onIssueClosed(ISSUE, as, 'bert')
    expect([saidTo('de'), saidTo('en')]).toEqual([german, english])
  })
})

describe('a reply on a point', () => {
  it('reaches everyone it is meant for with what was written, as news and not as work', async () => {
    await onIssueReplied(ISSUE, { text: 'Welche Tür?', recipients: ['anna', 'cleo'], actorUserId: 'bert', byAgent: false })
    const sent = vi.mocked(emitInboxItems).mock.calls.flatMap(([items]) => items)
    expect(sent.map((item) => [item.recipientUserId, item.type, item.anchorId, item.payload?.excerpt])).toEqual([
      ['anna', 'annotation.activity', 'i1', 'Welche Tür?'],
      ['cleo', 'annotation.activity', 'i1', 'Welche Tür?'],
    ])
    expect([saidTo('de'), saidTo('en')]).toEqual(['Bert hat zu einem offenen Punkt geantwortet', 'Bert replied on an open point'])
  })
})

describe('a point that is worded anew', () => {
  it('is no news, and the entry of whoever holds it reads the new words', async () => {
    await onIssueReworded({ ...ISSUE, body: 'Fluchtweg um 3 m kürzen' })
    expect(emitInboxItems).not.toHaveBeenCalled()
    expect(rewriteInboxPayloadsAnchoredOn).toHaveBeenCalledWith({
      organizationId: 'org',
      types: ['annotation.assigned_to_you'],
      anchorId: 'i1',
      facts: { excerpt: 'Fluchtweg um 3 m kürzen' },
    })
  })
})

describe('a date the holder moves themself', () => {
  it('is no news, and their entry stops naming the old one', async () => {
    await onIssueHeld(ISSUE, { assigneeUserId: 'bert', previous: 'bert', actorUserId: 'bert', byAgent: false })
    expect(emitInboxItems).not.toHaveBeenCalled()
    expect(rewriteInboxPayloadsAnchoredOn).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org', anchorId: 'i1', recipientUserId: 'bert', facts: { dueOn: '2027-01-15', reminder: null, variant: 'issue' } })
    )
  })

  it('a point taken for oneself leaves the inbox alone', async () => {
    await onIssueHeld(ISSUE, { assigneeUserId: 'bert', previous: null, actorUserId: 'bert', byAgent: false })
    expect(rewriteInboxPayloadsAnchoredOn).not.toHaveBeenCalled()
  })
})
