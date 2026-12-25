import { describe, expect, it } from 'vitest'
import { decisionFixture as decision, linkTo, waitingFixture } from './decision-fixture'
import { countRead, coversAll, readLog, unsaidPart, waitingForReader } from './log'

const read = (decisions: Parameters<typeof readLog>[0], given: Partial<Parameters<typeof readLog>[1]> = {}) =>
  readLog(decisions, { query: '', openedId: null, ...given }).map(({ folder, entries }) => [folder, entries.map(({ decision: { number }, under }) => [number, under.map((one) => one.number)])])

describe('readLog', () => {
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

  it('keeps a decision in its own folder when it would replace one from another', () => {
    const holds = decision(1, 'Holzfenster', { folder: 'Fenster' })
    expect(read([holds, waitingFixture(2, 'Dachfenster aus Alu', { folder: 'Dach', replaces: [linkTo(holds)] })])).toEqual([
      ['Dach', [[2, []]]],
      ['Fenster', [[1, []]]],
    ])
  })

  it('leaves out what is over unless somebody asks for it by word or by status', () => {
    const past = decision(1, 'Kupfer', { standing: 'replaced', folder: 'Dach' })
    const fits = (one: { folder: string | null }): boolean => one.folder === 'Dach'
    expect(read([past], { fits })).toEqual([])
    expect(read([past], { fits, query: 'kupfer' })).toHaveLength(1)
    expect(read([past], { fits, past: true })).toHaveLength(1)
  })

  it('sorts the folders by name and what lies in none last', () => {
    const log = [decision(1, 'a'), decision(2, 'b', { folder: 'Türen' }), decision(3, 'c', { folder: 'Dach' })]
    expect(read(log).map(([folder]) => folder)).toEqual(['Dach', 'Türen', null])
  })

  it('finds what is over when somebody searches, by folder, part, reason or person as well', () => {
    const log = [decision(1, 'Kupfer', { standing: 'replaced', folder: 'Dach', appliesTo: 'Haus B' }), decision(2, 'Eiche', { reason: 'Pflege', decidedByName: 'Moser' })]
    expect(countRead(readLog(log, { query: 'haus dach kupf', openedId: null }))).toBe(1)
    expect(countRead(readLog(log, { query: 'moser pflege', openedId: null }))).toBe(1)
    expect(countRead(readLog(log, { query: 'zink', openedId: null }))).toBe(0)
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
