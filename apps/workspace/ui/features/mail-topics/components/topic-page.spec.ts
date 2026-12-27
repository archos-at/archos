import { describe, expect, it } from 'vitest'
import type { TopicMailView } from '@/lib/project-topics/project-topics-wire'
import { splitLinksOf, toggledChoice } from './topic-page'

const mail = (entryId: string, threadId: string, via: TopicMailView['via']): TopicMailView => ({
  entryId,
  threadId,
  documentId: `doc-${threadId}`,
  threadName: threadId,
  heading: entryId,
  sender: null,
  party: null,
  sentAt: '2026-10-14T07:12:00.000Z',
  via,
})

const MAILS = [mail('a1', 'statik', 'thread'), mail('b1', 'behoerde', 'mail'), mail('a2', 'statik', 'thread'), mail('b2', 'behoerde', 'mail')]

describe('splitting a topic', () => {
  it('chooses every mail its thread carries together, and a single mail alone', () => {
    const chosen = toggledChoice(MAILS, new Set(), MAILS[0]!)
    expect([...chosen].sort()).toEqual(['a1', 'a2'])
    expect([...toggledChoice(MAILS, chosen, MAILS[2]!)]).toEqual([])
    expect([...toggledChoice(MAILS, new Set(), MAILS[1]!)]).toEqual(['b1'])
  })

  it('moves a thread once for its mails, and a single mail by itself', () => {
    expect(splitLinksOf(MAILS, new Set(['a1', 'a2', 'b2']))).toEqual({ threadIds: ['statik'], entryIds: ['b2'] })
  })
})
