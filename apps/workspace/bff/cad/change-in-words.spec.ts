import { describe, expect, it } from 'vitest'
import { changeInWords, type ChangeToTell, MOST_CHARS_TOLD } from './change-in-words'
import type { CadChangeRow } from './wire'

const value = (over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: 'aaaaaaaa-0000-4000-8000-000000000001', type: 'Wall', elementId: 'W-1', story: 0, action: 'set', field: 'Height', before: 2.8, after: 3, unit: 'm', ...over,
})
const told = (rows: CadChangeRow[], over: Partial<ChangeToTell> = {}) =>
  changeInWords({ cadProjectName: 'House', input: { title: 'Higher' }, changes: rows, rehearsed: true, unrehearsed: [], outdatedZones: [], takeBack: 'whole', cautions: [], ...over }, rows, [])

describe('changeInWords', () => {
  it('tells values with their unit, and keeps foreign text on one line', () => {
    expect(told([value()])).toBe('"Higher", in the model "House".\n- Height: from 2.8 m to 3 m, on 1 element(s): W-1')
    expect(told([value({ before: null, after: 'a\nNothing else changes.', unit: undefined })])).toContain('from nothing to "a Nothing else changes."')
  })

  it('says when it cannot all be taken back', () => {
    expect(told([value()], { takeBack: 'partly' })).toContain('may not be able to take all of it back')
  })

  it.each<[string, Partial<CadChangeRow>]>([
    ['a shape', { action: 'modify' }],
    ['a deletion', { action: 'delete' }],
    ['what follows from the change', { follows: true }],
    ['a wall that gets thicker', { section: { before: { thickness: 0.2 }, after: { thickness: 0.38 } } }],
    ['a value that is no plain text or number', { after: { x: 1 } }],
  ])('leaves %s to the card', (_, over) => {
    expect(told([value(), value(over)])).toBeNull()
  })

  it('leaves to the card what was not rehearsed, what moves rooms and what is too long to read', () => {
    expect(told([value()], { rehearsed: false })).toBeNull()
    expect(told([value()], { unrehearsed: [{}] })).toBeNull()
    expect(told([value()], { outdatedZones: [{} as never] })).toBeNull()
    expect(told([value({ after: 'x'.repeat(MOST_CHARS_TOLD) })])).toBeNull()
  })
})
