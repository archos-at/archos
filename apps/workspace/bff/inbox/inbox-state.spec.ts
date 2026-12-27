import { describe, expect, it } from 'vitest'
import { INBOX_SETTLED_BY, movesFor, placeOf, placeOfItem } from './inbox-state'
import { INBOX_TYPE_DEFINITIONS } from './registry'

const now = new Date('2026-12-22T10:00:00Z')
const AHEAD = '2026-12-23T08:00:00Z'
const BEHIND = '2026-12-22T09:59:59Z'
const item = { type: 'mention.requested', actionable: true, archived: false, state: 'read', snoozedUntil: null, href: '/x' } as const

describe('the place an item is in', () => {
  it.each([
    ['asks for something', { actionable: true, over: false, snoozedUntil: null }, 'todo'],
    ['asks for nothing', { actionable: false, over: false, snoozedUntil: null }, 'news'],
    ['was put off', { actionable: true, over: false, snoozedUntil: AHEAD }, 'later'],
    ['was put off until a moment that has come', { actionable: true, over: false, snoozedUntil: BEHIND }, 'todo'],
    ['is over, even while it was put off', { actionable: true, over: true, snoozedUntil: AHEAD }, 'done'],
  ] as const)('one that %s', (_, facts, place) => {
    expect(placeOf(facts, now)).toBe(place)
  })

  it.each([['resolved'], ['inert']] as const)('a request that is %s is done, and never drifts into the news', (state) => {
    expect(placeOfItem({ ...item, state }, now)).toBe('done')
  })
})

describe('the moves from it', () => {
  it('finishes and postpones what is open, and brings back what the person moved', () => {
    expect(movesFor(item)).toEqual(['finish', 'postpone'])
    expect(movesFor({ ...item, snoozedUntil: '2999-01-01T00:00:00Z' })).toEqual(['finish', 'postpone', 'bring-back'])
    expect(movesFor({ ...item, archived: true })).toEqual(['bring-back'])
  })

  it('never offers to put away what would read as an answer', () => {
    expect(movesFor({ ...item, type: 'decision.confirm_requested' })).toEqual(['postpone'])
  })

  it('lets go of a request the person can no longer open', () => {
    expect(movesFor({ ...item, type: 'decision.confirm_requested', href: null })).toEqual(['finish', 'postpone'])
  })

  it('brings nothing back that was settled where it came from', () => {
    expect(movesFor({ ...item, archived: true, state: 'resolved' })).toEqual([])
    expect(movesFor({ ...item, state: 'inert' })).toEqual([])
  })
})

it('says of every request what settles it, and of nothing else', () => {
  const requests = Object.entries(INBOX_TYPE_DEFINITIONS).flatMap(([type, definition]) => (definition.actionable ? [type] : []))
  expect(Object.keys(INBOX_SETTLED_BY).sort()).toEqual(requests.sort())
})
