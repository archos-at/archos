/**
 * @vitest-environment node
 */

import { describe, expect, test } from 'vitest'
import { summaryDuplicatesBody, workBeyondProposals } from './answer-meta-cards'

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

describe('workBeyondProposals', () => {
  const filed = { text: 'File the model', ref: 'p-1' }
  const shown = new Set(['p-1'])

  test('nothing is left of a report that only repeats a proposal shown as a card', () => {
    expect(workBeyondProposals({ type: 'work_report', proposed: [filed] }, shown)).toBeNull()
  })

  test('what no card says stays: another proposal, a blocked step, a line without a reference', () => {
    const other = { text: 'Rename the folder', ref: 'p-2' }
    const blocked = { text: 'Wait for the survey' }
    expect(workBeyondProposals({ type: 'work_report', proposed: [filed, other], blocked: [blocked] }, shown)).toMatchObject({
      proposed: [other],
      blocked: [blocked],
    })
  })
})
