/**
 * @vitest-environment node
 */

import { describe, expect, test } from 'vitest'
import { answerMetaToAnatomy, summaryDuplicatesBody } from './answer-meta-cards'

describe('summaryDuplicatesBody', () => {

  test('a citation-suffixed restatement still duplicates the opening', () => {
    expect(summaryDuplicatesBody('In GK 4 gilt REI 60. [1]', 'In GK 4 gilt REI 60.')).toBe(true)
    expect(summaryDuplicatesBody('In GK 4 gilt REI 60.', 'In GK 4 gilt REI 60. [2][3]\n\nWeiter.')).toBe(
      true
    )
  })

  test('a citation glued to the first terminator is still the opening sentence', () => {
    expect(
      summaryDuplicatesBody('In GK 4 gilt REI 60.', 'In GK 4 gilt REI 60.[1] Weitere Details.')
    ).toBe(true)
  })

  test('whitespace and case differences are not a second statement', () => {
    expect(
      summaryDuplicatesBody('  In  GK 4\ngilt REI 60. ', 'in gk 4 gilt rei 60.\n\nWeiter.')
    ).toBe(true)
  })

  test('a genuinely different summary is kept', () => {
    expect(
      summaryDuplicatesBody(
        'In GK 4 gilt REI 60; maßgeblich ist das Fluchtniveau.',
        'REI 60 gilt, und maßgeblich ist das Fluchtniveau.'
      )
    ).toBe(false)
  })

  test('a summary matching a later paragraph is not the opening restated', () => {
    expect(
      summaryDuplicatesBody('Maßgeblich ist das Fluchtniveau.', 'In GK 4 gilt REI 60.\n\nMaßgeblich ist das Fluchtniveau.')
    ).toBe(false)
  })

  test('absence on either side duplicates nothing', () => {
    expect(summaryDuplicatesBody(undefined, 'In GK 4 gilt REI 60.')).toBe(false)
    expect(summaryDuplicatesBody('In GK 4 gilt REI 60.', undefined)).toBe(false)
    expect(summaryDuplicatesBody('', 'In GK 4 gilt REI 60.')).toBe(false)
    expect(summaryDuplicatesBody('   ', 'In GK 4 gilt REI 60.')).toBe(false)
    expect(summaryDuplicatesBody('In GK 4 gilt REI 60.', '')).toBe(false)
  })
})

describe('a proposal that has its own card', () => {
  const proposed = [{ text: 'Wände ändern', ref: 'p1' }, { text: 'Ordner anlegen', ref: 'p2' }]

  test('is not listed again beside it', () => {
    const work = answerMetaToAnatomy({ v: 1, work: { proposed } }, [{ proposal_id: 'p1' }])?.work
    expect(work?.proposed?.map(({ ref }) => ref)).toEqual(['p2'])
  })

  test('takes the whole list away when nothing else stands in it', () => {
    const cards = [{ proposal_id: 'p1' }, { proposal_id: 'p2' }]
    expect(answerMetaToAnatomy({ v: 1, work: { proposed } }, cards)).toBeNull()
  })
})
