import { describe, expect, it } from 'vitest'
import type { TopicAgreementView } from '@/lib/project-topics/project-topics-wire'
import { agreementGroups, quotedSelection } from './topic-agreements'

const agreement = (id: string, status: TopicAgreementView['status'], superseded = false): TopicAgreementView => ({
  id,
  quote: id,
  status,
  superseded,
  mail: { entryId: id, threadId: 't', documentId: 'd', threadName: 'Träger DG', heading: '', sender: null, party: null, sentAt: '2026-10-14T07:12:00.000Z', removed: false },
  marked: { userId: 'u', name: null, at: '2026-10-14T07:12:00.000Z' },
  confirmed: null,
  revoked: null,
})

describe('the agreed state section', () => {
  it('shows the current state, the open proposals, and the rest as history', () => {
    const current = agreement('now', 'agreed')
    const groups = agreementGroups({
      current,
      all: [agreement('open', 'proposed'), current, agreement('old', 'agreed', true), agreement('gone', 'revoked')],
      canRevokeAgreed: false,
    })
    expect(groups.current?.id).toBe('now')
    expect(groups.proposals.map((item) => item.id)).toEqual(['open'])
    expect(groups.history.map((item) => item.id)).toEqual(['old', 'gone'])
  })

  it('takes a selection only when it lies inside the mail text', () => {
    const inside = { id: 'inside' }
    const container = { contains: (node: unknown) => node === inside } as unknown as Node
    const selection = (node: unknown, text: string) => ({
      rangeCount: 1,
      toString: () => text,
      getRangeAt: () => ({ commonAncestorContainer: node }) as unknown as Range,
    })
    expect(quotedSelection(container, selection(inside, ' 5,0 kN/m²\n  bleibt '))).toBe('5,0 kN/m² bleibt')
    expect(quotedSelection(container, selection({ id: 'outside' }, 'Menü'))).toBe('')
    expect(quotedSelection(container, null)).toBe('')
  })
})
