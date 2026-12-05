/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { isOlderTitleBlock, readDate, readTitleBlock, type PageText } from './title-block-reading'

const BOX = { x: 0.7, y: 0.8, w: 0.28, h: 0.18 }
const LINE = 0.008

const run = (text: string, x: number, y: number, w = 0.03): PageText => ({ text, x, y, w, h: LINE })

describe('readDate', () => {
  it('reads the dates a title block prints', () => {
    expect(readDate('2026-11-06')).toBe('2026-11-06')
    expect(readDate('6.11.2026')).toBe('2026-11-06')
    expect(readDate('06.11.26')).toBe('2026-11-06')
    expect(readDate('6 Nov 2026')).toBe('2026-11-06')
    expect(readDate('6. November 2026')).toBe('2026-11-06')
    expect(readDate('27. Okt. 2026')).toBe('2026-10-27')
  })

  it('reads no day that does not exist, and nothing from a scale or a number', () => {
    expect(readDate('31.02.2026')).toBeNull()
    expect(readDate('M 1:100')).toBeNull()
    expect(readDate('A-102')).toBeNull()
  })
})

describe('readTitleBlock', () => {
  it('reads the code and the issue date beside their labels in the title block (v13)', () => {
    const runs = [
      run('Nordbahnstrasse Housing', 0.72, 0.82, 0.15),
      run('A-102 Level 2 floor plan', 0.72, 0.84, 0.15),
      run('Index', 0.72, 0.9),
      run('B', 0.76, 0.9, 0.006),
      run('Datum', 0.72, 0.92),
      run('06.11.2026', 0.76, 0.92, 0.05),
      run('M 1:100', 0.9, 0.92),
    ]
    expect(readTitleBlock(runs, BOX)).toEqual({ code: 'B', issuedOn: '2026-11-06' })
  })

  it('takes the latest index of a revision table under its label', () => {
    const runs = [
      run('Index', 0.72, 0.86),
      run('A', 0.72, 0.875, 0.006),
      run('B', 0.72, 0.89, 0.006),
      run('C', 0.72, 0.905, 0.006),
      run('Stand: 27.11.2026', 0.8, 0.95, 0.08),
    ]
    expect(readTitleBlock(runs, BOX)).toEqual({ code: 'C', issuedOn: '2026-11-27' })
  })

  it('reads nothing outside the title block', () => {
    const runs = [run('Index', 0.1, 0.1), run('D', 0.14, 0.1, 0.006), run('Datum 15.12.2026', 0.1, 0.12, 0.08)]
    expect(readTitleBlock(runs, BOX)).toEqual({ code: null, issuedOn: null })
  })

  it('takes the latest unlabelled date only inside a box the page map found', () => {
    const runs = [run('gezeichnet 02.11.2026', 0.72, 0.9, 0.1), run('geprüft 06.11.2026', 0.72, 0.92, 0.1)]
    expect(readTitleBlock(runs, BOX).issuedOn).toBe('2026-11-06')
    expect(readTitleBlock(runs.map((each) => ({ ...each, x: each.x - 0.1 })), null).issuedOn).toBeNull()
  })
})

describe('isOlderTitleBlock: the warning fires only for an older title block', () => {
  it('fires for a lower code of the same kind', () => {
    expect(isOlderTitleBlock({ code: 'B', issuedOn: '2026-11-06' }, { code: 'C', issuedOn: '2026-11-27' })).toBe(true)
    expect(isOlderTitleBlock({ code: '2', issuedOn: null }, { code: '3', issuedOn: null })).toBe(true)
  })

  it('does not fire for a higher code, even with an earlier date', () => {
    expect(isOlderTitleBlock({ code: 'D', issuedOn: '2026-11-01' }, { code: 'C', issuedOn: '2026-11-27' })).toBe(false)
  })

  it('compares the issue dates when the codes are equal or of different kinds', () => {
    expect(isOlderTitleBlock({ code: 'C', issuedOn: '2026-11-20' }, { code: 'C', issuedOn: '2026-11-27' })).toBe(true)
    expect(isOlderTitleBlock({ code: 'C', issuedOn: '2026-11-27' }, { code: 'C', issuedOn: '2026-11-27' })).toBe(false)
    expect(isOlderTitleBlock({ code: '2', issuedOn: '2026-12-01' }, { code: 'C', issuedOn: '2026-11-27' })).toBe(false)
  })

  it('does not fire when either title block could not be read', () => {
    expect(isOlderTitleBlock({ code: null, issuedOn: null }, { code: 'C', issuedOn: '2026-11-27' })).toBe(false)
    expect(isOlderTitleBlock({ code: 'B', issuedOn: '2026-11-06' }, { code: null, issuedOn: null })).toBe(false)
    expect(isOlderTitleBlock({ code: 'B', issuedOn: null }, { code: null, issuedOn: '2026-11-27' })).toBe(false)
  })
})
