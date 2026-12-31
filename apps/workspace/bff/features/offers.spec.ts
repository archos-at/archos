import { describe, expect, it } from 'vitest'
import { OFFERS, offerUnder, standingFrom, withStandingsJoined, type OfferedFeature, type Reader, type SettledAnswer } from './offers'

const answer = (over: Partial<SettledAnswer> = {}): SettledAnswer => ({ inProject: true, length: 1200, cards: new Set(), ofAutomation: false, countedOnPlan: false, cites: new Set(), ...over })
const everything = OFFERS.map(({ feature }) => feature)
const reader = (standing: Reader['standing'] = {}, held: OfferedFeature[] = everything): Reader => ({ held: new Set(held), standing })
const LAST = { messageId: 'm9', last: true }
const offered = (given: SettledAnswer, to = reader(), at = LAST) => offerUnder(given, at, to)?.feature

describe('the offer under an answer', () => {
  it.each([
    ['counted on a plan', answer({ countedOnPlan: true }), 'docs.measure_rooms'],
    ['shows the model', answer({ cards: new Set(['ifc_schedule'] as const) }), 'model.check'],
    ['did some work', answer({ kind: 'work' }), 'automation.tasks'],
    ['read the web', answer({ cites: new Set(['web'] as const) }), 'automation.tasks'],
    ['compared two versions', answer({ cards: new Set(['revision_compare'] as const) }), 'docs.annotations'],
    ['ruled on something', answer({ kind: 'ruling' }), 'docs.annotations'],
    ['is a long explanation', answer({ kind: 'walkthrough' }), 'docs.agent_authored'],
  ])('fits an answer that %s', (_, given, feature) => {
    expect(offered(given)).toBe(feature as OfferedFeature)
  })

  it.each([
    ['is short and plain', answer({ kind: 'direct' })],
    ['looked at a photo or a letter', answer({ cards: new Set(['look'] as const) })],
    ['has measured already', answer({ countedOnPlan: true, cites: new Set(['measurement'] as const) })],
    ['set up the task itself', answer({ kind: 'work', cards: new Set(['task_created'] as const) })],
    ['proposes an automation, or is what one delivered', answer({ kind: 'work', ofAutomation: true })],
    ['wrote the document itself', answer({ kind: 'walkthrough', cards: new Set(['document_draft'] as const) })],
    ['belongs to no project', answer({ kind: 'ruling', inProject: false })],
  ])('does not stand under an answer that %s', (_, given) => {
    expect(offered(given)).toBeUndefined()
  })

  it('names only what the office has, and falls through to the next that fits', () => {
    const both = answer({ kind: 'work', confidence: 'low' })
    expect(offered(both, reader({}, ['docs.annotations']))).toBe('docs.annotations')
    expect(offered(both, reader({}, []))).toBeUndefined()
  })

  it('is over once taken', () => {
    const taken = reader({ 'docs.annotations': { shownUnder: ['m9'], taken: true } })
    expect(offered(answer({ kind: 'ruling' }), taken)).toBeUndefined()
  })

  it('stands under three answers, and stays under those', () => {
    const shown = reader({ 'docs.annotations': { shownUnder: ['m1', 'm2', 'm3'], taken: false } })
    expect(offered(answer({ kind: 'ruling' }), shown)).toBeUndefined()
    expect(offered(answer({ kind: 'ruling' }), shown, { messageId: 'm2', last: false })).toBe('docs.annotations')
  })

  it('is new only under the last answer', () => {
    expect(offered(answer({ kind: 'ruling' }), reader(), { messageId: 'm1', last: false })).toBeUndefined()
  })

  it('keeps what another device already knew', () => {
    const stored = { locale: 'de', 'offer:docs.annotations': { shownUnder: ['m1'], taken: true } }
    const patch = { theme: 'dark', 'offer:docs.annotations': { shownUnder: ['m2'], taken: false } }
    expect(withStandingsJoined(stored, patch)).toEqual({ theme: 'dark', 'offer:docs.annotations': { shownUnder: ['m1', 'm2'], taken: true } })
  })

  it('reads what is stored and passes over what is not its own', () => {
    expect(
      standingFrom({ locale: 'de', 'offer:docs.measure_rooms': { shownUnder: ['m1', 4], taken: true }, 'offer:model.check': 'x' }),
    ).toEqual({ 'docs.measure_rooms': { shownUnder: ['m1'], taken: true } })
  })
})
