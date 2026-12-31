import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/inbox/service', () => ({ emitInboxItems: vi.fn(), resolveInboxItemsFor: vi.fn(), rewriteInboxPayloadsAnchoredOn: vi.fn() }))
vi.mock('@/lib/inbox/best-effort', () => ({ bestEffortInbox: (_what: string, _org: string, run: () => Promise<void>) => run() }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn(async () => ({ name: 'Lindengasse' })) }))
vi.mock('./waiting-repository', () => ({ waitingDecisionsOf: vi.fn() }))

import { namespaceRoot, translatorFor } from '@/i18n/namespace'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import { emitInboxItems, resolveInboxItemsFor, rewriteInboxPayloadsAnchoredOn } from '@/lib/inbox/service'
import type { InboxItemView } from '@/lib/inbox/types'
import { onConfirmationAsked, onDecisionAnswered, onReminded, onReturned, onSaidOver, keepAskedOf } from './notices'
import { waitingDecisionsOf } from './waiting-repository'

const DECISION = { id: 'd1', organizationId: 'org', projectId: 'p1', statement: 'Fenster in Holz-Alu', askedUserId: 'nora', writtenBy: 'timo', confirmedBy: null, overSaidBy: null, internal: false }
const sent = () => vi.mocked(emitInboxItems).mock.calls.flatMap(([items]) => items)
const waits = (waiting: number, statement = 'Fenster in Holz-Alu', internal = false) =>
  vi.mocked(waitingDecisionsOf).mockResolvedValue({ waiting, newest: waiting === 0 ? [] : [{ statement, internal, overNote: null, asksIfOver: false }] })
const copyOf = (locale: 'de' | 'en') => {
  const [emission] = sent()
  const item = { ...emission, href: '/x', count: 1, actorName: 'Nora', waiting: emission!.payload?.waiting, excerpt: emission!.payload?.excerpt ?? null, related: null, mentions: [], state: 'unread', subject: 'Lindengasse', variant: emission!.payload?.variant }
  return inboxItemCopy(item as unknown as InboxItemView, translatorFor(collaborationCopy, locale), namespaceRoot(collaborationCopy, locale), locale)
}
const said = (locale: 'de' | 'en'): string => copyOf(locale).title

beforeEach(() => vi.clearAllMocks())

describe('being asked to confirm', () => {
  it('is one entry per project: by its sentence for one, by their number and nobody’s name for several', async () => {
    waits(1)
    await onConfirmationAsked(DECISION, 'timo')
    expect(sent()[0]).toMatchObject({ recipientUserId: 'nora', actorUserId: 'timo' })
    expect(copyOf('de')).toMatchObject({ title: 'In „Lindengasse“ wartet eine Entscheidung auf Ihre Antwort', body: 'Fenster in Holz-Alu' })
    expect(copyOf('en')).toMatchObject({ title: 'A decision in “Lindengasse” is waiting for your answer', body: 'Fenster in Holz-Alu' })
    const [first] = sent()
    vi.mocked(emitInboxItems).mockClear()
    const newest = [{ statement: 'Sockel in Beton', internal: false }, { statement: 'Preisgrenze 1,2 Mio.', internal: true }, { statement: 'Tür '.repeat(40), internal: false }].map((one) => ({ ...one, overNote: null, asksIfOver: false }))
    vi.mocked(waitingDecisionsOf).mockResolvedValue({ waiting: 7, newest })
    await onConfirmationAsked({ ...DECISION, id: 'd2' }, 'timo')
    expect(sent()[0]).toMatchObject({ groupKey: first!.groupKey, actorUserId: null })
    expect(copyOf('de')).toMatchObject({ title: 'In „Lindengasse“ warten 7 Entscheidungen auf Ihre Antwort', body: expect.stringMatching(/^Sockel in Beton · (Tür )+T?ü?r?…$/) })
    expect(copyOf('de').body!.length).toBeLessThan(100)
    vi.mocked(emitInboxItems).mockClear()
    vi.mocked(waitingDecisionsOf).mockResolvedValue({ waiting: 7, newest: newest.slice(1, 2) })
    await onConfirmationAsked({ ...DECISION, id: 'd2' }, 'timo')
    expect(copyOf('en')).toMatchObject({ title: '7 decisions in “Lindengasse” are waiting for your answer', body: 'Until you answer, they do not hold.' })
  })

  it('names the sentence and who waits for it when reminded, however many others wait there', async () => {
    waits(7)
    await onConfirmationAsked(DECISION, 'timo')
    const [first] = sent()
    vi.mocked(emitInboxItems).mockClear()
    await onReminded(DECISION, 'timo')
    expect(sent()[0]).toMatchObject({ groupKey: first!.groupKey, recipientUserId: 'nora', actorUserId: 'timo', payload: { excerpt: 'Fenster in Holz-Alu', waiting: 7 } })
    expect(copyOf('de')).toMatchObject({ title: 'Nora erinnert Sie an eine Entscheidung in „Lindengasse“', body: 'Fenster in Holz-Alu' })
    expect(copyOf('en')).toMatchObject({ title: 'Nora reminds you of a decision in “Lindengasse”', body: 'Fenster in Holz-Alu' })
    vi.mocked(emitInboxItems).mockClear()
    await onReminded({ ...DECISION, internal: true }, 'timo')
    expect(sent()[0]!.payload).toMatchObject({ excerpt: null })
    vi.mocked(emitInboxItems).mockClear()
    await onReminded(DECISION, 'timo', 'Der Tischler bestellt am Montag')
    expect(copyOf('de').body).toBe('Fenster in Holz-Alu · "Der Tischler bestellt am Montag"')
  })

  it('comes back to whoever wrote it down when the person asked knows nothing of it', async () => {
    waits(1)
    await onReturned(DECISION, 'nora')
    expect(sent()[0]).toMatchObject({ type: 'decision.confirm_requested', recipientUserId: 'timo', actorUserId: 'nora', payload: { waiting: 1 } })
    expect(copyOf('de')).toMatchObject({ title: 'Nora weiß nichts von einer Entscheidung, die Sie in „Lindengasse“ festgehalten haben', body: 'Fenster in Holz-Alu' })
    expect(said('en')).toBe('Nora knows nothing of a decision you recorded in “Lindengasse”')
    vi.mocked(emitInboxItems).mockClear()
    await onReturned({ ...DECISION, internal: true }, 'nora')
    expect(copyOf('de').body).toBe('Solange niemand sie bestätigt, gilt sie nicht.')
  })

  it('says who thinks that one is over, and why', async () => {
    waits(3)
    await onSaidOver(DECISION, 'lena', 'nora', 'Zu teuer')
    expect(sent()[0]).toMatchObject({ type: 'decision.confirm_requested', recipientUserId: 'lena', actorUserId: 'nora', payload: { waiting: 3 } })
    expect(copyOf('de')).toMatchObject({ title: 'Nora meint, eine Entscheidung in „Lindengasse“ gilt nicht mehr', body: 'Fenster in Holz-Alu · "Zu teuer"' })
    expect(said('en')).toBe('Nora says a decision in “Lindengasse” no longer holds')
    vi.mocked(emitInboxItems).mockClear()
    await onSaidOver({ ...DECISION, internal: true }, 'lena', 'nora', 'Zu teuer')
    expect(copyOf('de').body).toBe('Bis Sie antworten, gilt sie weiter.')
  })

  it('goes on asking whether it is over, not for a confirmation, once the others are answered', async () => {
    const left = { statement: 'Fenster in Holz-Alu', internal: false, overNote: 'Zu teuer', asksIfOver: true }
    vi.mocked(waitingDecisionsOf).mockResolvedValue({ waiting: 1, newest: [left] })
    await keepAskedOf({ organizationId: 'org', projectId: 'p1' }, 'nora')
    const facts = { waiting: 1, variant: 'whether_over', excerpt: 'Fenster in Holz-Alu · "Zu teuer"' }
    expect(rewriteInboxPayloadsAnchoredOn).toHaveBeenCalledWith(expect.objectContaining({ facts }))
    vi.mocked(waitingDecisionsOf).mockResolvedValue({ waiting: 1, newest: [{ ...left, internal: true }] })
    await onConfirmationAsked(DECISION, 'timo')
    expect(copyOf('de')).toMatchObject({ title: 'Sie werden gefragt, ob eine Entscheidung in „Lindengasse“ noch gilt', body: 'Bis Sie antworten, gilt sie weiter.' })
    expect(said('en')).toBe('You are asked whether a decision in “Lindengasse” still holds')
  })

  it('keeps the words of an internal decision out of the entry and its push', async () => {
    waits(1, 'Preisgrenze 1,2 Mio.', true)
    await onConfirmationAsked({ ...DECISION, internal: true }, 'timo')
    expect(sent()[0]!.payload).toMatchObject({ subject: 'Lindengasse', excerpt: null })
  })

  it('tells nobody about their own', async () => {
    await onConfirmationAsked(DECISION, 'nora')
    expect(sent()).toEqual([])
  })

  it('counts down without calling again, and settles once nothing waits any more', async () => {
    const scope = { organizationId: 'org', projectId: 'p1' }
    waits(1)
    await keepAskedOf(scope, 'nora')
    expect(rewriteInboxPayloadsAnchoredOn).toHaveBeenCalledWith(
      expect.objectContaining({ anchorId: 'p1', recipientUserId: 'nora', facts: { waiting: 1, variant: 'one', excerpt: 'Fenster in Holz-Alu' } })
    )
    expect([sent(), vi.mocked(resolveInboxItemsFor).mock.calls]).toEqual([[], []])
    waits(0)
    await keepAskedOf(scope, 'nora')
    expect(resolveInboxItemsFor).toHaveBeenCalledTimes(1)
  })
})

describe('what the author hears', () => {
  it.each([
    ['confirmed', 'Nora hat bestätigt, was Sie festgehalten haben', 'Nora confirmed what you recorded'],
    ['passed_on', 'Nora sagt, jemand anderer hat das entschieden', 'Nora says somebody else decided this'],
    ['taken_back', 'Nora hat die Bestätigung zurückgenommen', 'Nora took the confirmation back'],
    ['held_again', 'Nora sagt, das gilt doch noch', 'Nora says this holds after all'],
    ['outdated', 'Nora sagt, das gilt nicht mehr', 'Nora says this no longer holds'],
    ['denied', 'Nora sagt, das wurde nicht entschieden', 'Nora says this was not decided'],
  ] as const)('says that it was %s', async (outcome, de, en) => {
    await onDecisionAnswered(DECISION, outcome, 'nora')
    expect(sent()[0]).toMatchObject({ recipientUserId: 'timo', anchorId: 'd1', payload: { variant: outcome } })
    expect([said('de'), said('en')]).toEqual([de, en])
  })

  it('tells whoever said that it is over how that was answered', async () => {
    for (const outcome of ['still_holds', 'outdated'] as const) {
      await onDecisionAnswered({ ...DECISION, writtenBy: 'nora', confirmedBy: 'nora', overSaidBy: 'timo' }, outcome, 'nora')
      expect(sent().map(({ recipientUserId }) => recipientUserId)).toEqual(['timo'])
      expect(said('de')).toBe(outcome === 'outdated' ? 'Nora sagt, das gilt nicht mehr' : 'Nora sagt, das gilt weiter')
      vi.mocked(emitInboxItems).mockClear()
    }
  })

  it('says to whoever confirmed it as well that somebody ended it, and to nobody what they did themselves', async () => {
    await onDecisionAnswered({ ...DECISION, confirmedBy: 'lena' }, 'outdated', 'nora')
    expect(sent().map(({ recipientUserId }) => recipientUserId)).toEqual(['timo', 'lena'])
    vi.mocked(emitInboxItems).mockClear()
    await onDecisionAnswered({ ...DECISION, confirmedBy: 'timo' }, 'outdated', 'timo')
    expect(sent()).toEqual([])
    await onDecisionAnswered({ ...DECISION, confirmedBy: 'lena' }, 'replaces_another', 'nora')
    expect(sent()[0]).toMatchObject({ recipientUserId: 'lena', payload: { excerpt: 'Fenster in Holz-Alu' } })
    expect([sent().length, said('de'), said('en')]).toEqual([1, 'Nora sagt, Ihre Entscheidung ersetzt eine frühere', 'Nora says your decision replaces an earlier one'])
  })
})
