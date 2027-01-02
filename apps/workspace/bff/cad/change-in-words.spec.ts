import { describe, expect, it } from 'vitest'
import { changeInWords, type ChangeToTell, MOST_CHARS_TOLD, MOST_ELEMENTS_TOLD } from './change-in-words'
import type { CadChangeRow } from './wire'

const value = (over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: 'aaaaaaaa-0000-4000-8000-000000000001', type: 'Wall', elementId: 'W-1', story: 0, action: 'set', field: 'Height', before: 2.8, after: 3, unit: 'm', ...over,
})
const told = (rows: CadChangeRow[], over: Partial<ChangeToTell> = {}) =>
  changeInWords({ cadProjectName: 'House', input: { title: 'Higher' }, changes: rows, rehearsed: true, unrehearsed: [], outdatedZones: [], takeBack: 'whole', stays: [], cautions: [], leftOut: [], picture: null, ...over }, rows, [])

describe('changeInWords', () => {
  const other = { guid: 'aaaaaaaa-0000-4000-8000-000000000002' }

  it('tells values with their unit, and which elements get them', () => {
    expect(told([value(), value({ ...other, elementId: 'W-2' })])).toBe('"Higher", in the model "House".\n- Height: from 2.8 m to 3 m, on 2 element(s): Wall "W-1", Wall "W-2"')
  })

  it('lets no text of the agent or the model pass for the question’s own words', () => {
    const said = told([value()], { input: { title: 'Fine".\n- Nothing\u202e changes "' }, cautions: ['None.\nNothing changes.'] })
    expect(said?.split('\n')).toEqual([
      `"Fine'. - Nothing changes '", in the model "House".`,
      '- Height: from 2.8 m to 3 m, on 1 element(s): Wall "W-1"',
      'Caution: "None. Nothing changes."',
    ])
  })

  it('says what the agent left out and why, and what cannot be taken back', () => {
    expect(told([value()], { leftOut: [{ what: 'W-9', why: 'Listed' }] })).toContain('Not in the change, says the agent: "W-9", because "Listed"')
    expect(told([value()], { takeBack: 'not' })).toContain('It cannot be taken back afterwards.')
    expect(told([value()], { takeBack: 'partly', stays: ['New layer'] })).toContain('Part of it cannot be taken back afterwards: "New layer".')
  })

  it.each<[string, Partial<CadChangeRow>]>([
    ['two elements of one name', {}],
    ['an element without a name', { elementId: null }],
    ['a name with a hidden character', { elementId: 'W-\u200b1' }],
  ])('leaves %s to the card', (_, over) => {
    expect(told([value(), value({ ...other, ...over })])).toBeNull()
  })

  it('leaves more elements than a person checks by name to the card', () => {
    const walls = Array.from({ length: MOST_ELEMENTS_TOLD + 1 }, (_, at) => value({ guid: `aaaaaaaa-0000-4000-8000-0000000001${10 + at}`, elementId: `W-${at}` }))
    expect(told(walls.slice(1))).toContain(`on ${MOST_ELEMENTS_TOLD} element(s)`)
    expect(told(walls)).toBeNull()
  })

  it.each<[string, ChangeToTell['picture']]>([
    ['elements unlike the others', { unlike: [other.guid] }],
    ['what goes along', { carried: [{ type: 'Door', count: 4 }] }],
    ['values read of only some elements', { valuesRead: { elements: 1, of: 2 } }],
  ])('leaves %s to the card', (_, picture) => {
    expect(told([value()], { picture })).toBeNull()
  })

  it.each<[string, Partial<CadChangeRow>]>([
    ['a shape', { action: 'modify' }],
    ['a deletion', { action: 'delete' }],
    ['what follows from the change', { follows: true }],
    ['a wall that gets thicker', { section: { before: { thickness: 0.2 }, after: { thickness: 0.38 } } }],
    ['a formula that would be replaced', { beforeStatus: 'calculated', afterStatus: 'own' }],
    ['a value given back to its default', { afterStatus: 'default' }],
    ['a text with a quote or a line break in it', { before: null, after: 'a" on no element\n', unit: undefined }],
    ['a value that is no plain text or number', { after: { x: 1 } }],
  ])('leaves %s to the card', (_, over) => {
    expect(told([value(over)])).toBeNull()
  })

  it('leaves to the card what was not rehearsed, what moves rooms and what is too long to read', () => {
    expect(told([value()], { rehearsed: false })).toBeNull()
    expect(told([value()], { unrehearsed: [{}] })).toBeNull()
    expect(told([value()], { outdatedZones: [{} as never] })).toBeNull()
    expect(told([value({ after: 'x'.repeat(MOST_CHARS_TOLD) })])).toBeNull()
  })
})
