import { describe, expect, it } from 'vitest'
import { decisionFixture as decision, linkTo, waitingFixture } from './decision-fixture'
import { countRead, coversAll, logTopics, unsaidPart, waitingForReader } from './log'

const read = (decisions: Parameters<typeof logTopics>[0], given: Partial<Parameters<typeof logTopics>[1]> = {}) =>
  logTopics(decisions, { query: '', openedId: null, ...given }).map(({ topic, entries }) => [topic, entries.map(({ decision: { number }, under }) => [number, under.map((one) => one.number)])])

describe('logTopics', () => {
  it('reads what holds first, then what waits, then what is open, and leaves out what is over', () => {
    const log = [
      decision(1, 'Zink oder Blech?', { standing: 'open' }),
      waitingFixture(2, 'Blech'),
      decision(3, 'Zink'),
      decision(4, 'Kupfer', { standing: 'replaced' }),
      decision(5, 'Blei', { standing: 'not_decided' }),
    ]
    expect(read(log)).toEqual([[null, [[3, []], [2, []], [1, []]]]])
  })

  it('puts what would replace a sentence under it until somebody confirms it', () => {
    const holds = decision(1, 'Zink')
    const next = waitingFixture(2, 'Blech', { replaces: [linkTo(holds)] })
    expect(read([holds, next])).toEqual([[null, [[1, [2]]]]])
    const over = { ...holds, standing: 'replaced' as const, replacedBy: [linkTo(next)] }
    expect(read([over, { ...next, standing: 'confirmed' }])).toEqual([[null, [[2, []]]]])
  })

  it('sorts the folders by name and what lies in none last', () => {
    const log = [decision(1, 'a'), decision(2, 'b', { topic: 'Türen' }), decision(3, 'c', { topic: 'Dach' })]
    expect(read(log).map(([topic]) => topic)).toEqual(['Dach', 'Türen', null])
  })

  it('finds what is over when somebody searches, by folder, reason or person as well', () => {
    const log = [decision(1, 'Kupfer', { standing: 'replaced', topic: 'Dach' }), decision(2, 'Eiche', { reason: 'Pflege', decidedByName: 'Moser' })]
    expect(countRead(logTopics(log, { query: 'dach kupf', openedId: null }))).toBe(1)
    expect(countRead(logTopics(log, { query: 'moser pflege', openedId: null }))).toBe(1)
    expect(countRead(logTopics(log, { query: 'zink', openedId: null }))).toBe(0)
  })

  it('shows the one a link opens, whatever its standing', () => {
    const past = decision(1, 'Kupfer', { standing: 'replaced' })
    expect(read([past], { openedId: past.id })).toEqual([[null, [[1, []]]]])
  })
})

describe('unsaidPart', () => {
  it.each([
    ['EG', 'Fliesen verlegen', 'EG'],
    ['OG', 'Vogelschutzglas', 'OG'],
    ['Haus B', 'Attika Haus B 1,00 m', null],
    ['haus b', 'Attika Haus B, 1,00 m', null],
    [null, 'Zink', null],
  ])('says %s beside "%s": %s', (appliesTo, statement, said) => {
    expect(unsaidPart({ appliesTo, statement })).toBe(said)
  })
})

describe('coversAll', () => {
  it('lets a decision about a part replace only one about the same part', () => {
    expect(coversAll({ appliesTo: null }, { appliesTo: 'Haus B' })).toBe(true)
    expect(coversAll({ appliesTo: 'haus b' }, { appliesTo: 'Haus B' })).toBe(true)
    expect(coversAll({ appliesTo: 'Haus B' }, { appliesTo: null })).toBe(false)
    expect(coversAll({ appliesTo: 'Haus B' }, { appliesTo: 'Haus A' })).toBe(false)
  })
})

it('asks first about what would replace something', () => {
  const holds = decision(1, 'Zink')
  const log = [waitingFixture(2, 'Eiche'), waitingFixture(3, 'Blech', { replaces: [linkTo(holds)] }), waitingFixture(4, 'Glas', { waitsForMe: false }), holds]
  expect(waitingForReader(log).map(({ number }) => number)).toEqual([3, 2])
})
