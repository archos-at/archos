import { describe, expect, it } from 'vitest'
import type { TopicAgreementRow } from '@/lib/db/schema/project-topics'
import { agreementsView, removedMail, type AgreementSource } from './agreement-view'

const day = (date: number) => new Date(Date.UTC(2026, 9, date))

function source(id: string, mailDay: number, state: { confirmed?: number; revoked?: number }): AgreementSource {
  const agreement = {
    id,
    quote: `Stand ${id}`,
    markedBy: 'user-1',
    markedAt: day(mailDay),
    confirmedBy: state.confirmed ? 'user-2' : null,
    confirmedAt: state.confirmed ? day(state.confirmed) : null,
    revokedBy: state.revoked ? 'user-3' : null,
    revokedAt: state.revoked ? day(state.revoked) : null,
    revokeReason: state.revoked ? 'Statik neu gerechnet' : null,
  } as TopicAgreementRow
  const mail = { entryId: `entry-${id}`, threadId: 't', documentId: 'd', threadName: 'Träger DG', heading: '', sender: null, party: null, sentAt: day(mailDay).toISOString(), removed: false as const }
  return { agreement, mail }
}

const names = new Map([['user-2', 'Anna Hartmann']])
const nameOf = (userId: string) => names.get(userId) ?? null

describe('the agreed state of a topic', () => {
  it('is the confirmed agreement quoting the latest mail; earlier ones are superseded', () => {
    const view = agreementsView([source('early', 3, { confirmed: 4 }), source('late', 9, { confirmed: 10 }), source('open', 12, {})], nameOf, false)
    expect(view.current?.id).toBe('late')
    expect(view.all.map((agreement) => [agreement.id, agreement.status, agreement.superseded])).toEqual([
      ['open', 'proposed', false],
      ['late', 'agreed', false],
      ['early', 'agreed', true],
    ])
    expect(view.current?.confirmed).toEqual({ userId: 'user-2', name: 'Anna Hartmann', at: day(10).toISOString() })
  })

  it('falls back to an earlier agreed state when the later one is revoked, and keeps the revoked one with its reason', () => {
    const view = agreementsView([source('early', 3, { confirmed: 4 }), source('late', 9, { confirmed: 10, revoked: 11 })], nameOf, true)
    expect(view.current?.id).toBe('early')
    expect(view.current?.superseded).toBe(false)
    expect(view.all[0]).toMatchObject({ id: 'late', status: 'revoked', revoked: { userId: 'user-3', name: null, reason: 'Statik neu gerechnet' } })
  })

  it('has no agreed state while nothing is confirmed', () => {
    expect(agreementsView([source('open', 5, {})], nameOf, false).current).toBeNull()
  })

  it('keeps an agreed state whose mail was deleted, from what the row kept of the mail', () => {
    const gone = source('gone', 9, { confirmed: 10 })
    const row = { ...gone.agreement, entryId: null, mailSentAt: day(9), mailHeading: '09.10.2026 · Thomas Keller', mailSender: 'Thomas Keller' } as TopicAgreementRow
    const view = agreementsView([source('early', 3, { confirmed: 4 }), { agreement: row, mail: removedMail(row) }], nameOf, false)
    expect(view.current?.id).toBe('gone')
    expect(view.current?.mail).toEqual({ removed: true, heading: '09.10.2026 · Thomas Keller', sender: 'Thomas Keller', sentAt: day(9).toISOString() })
  })
})
