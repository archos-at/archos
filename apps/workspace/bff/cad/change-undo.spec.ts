import { describe, expect, it } from 'vitest'
import { guidKey } from './change-selection'
import { type AppliedChange, elementsToRemember, inverseOf, sameValue, stepsNow, changedAlongAndNotRestored, undoStepsFor } from './change-undo'
import type { CadChangeRow } from './wire'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const row = (over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: A, type: 'Wall', elementId: 'W-1', story: 0, action: 'set', field: 'Status', before: 'Bestand', after: 'Abbruch', ...over,
})
const applied = (over: Partial<AppliedChange> = {}): AppliedChange => ({
  title: 'Abbruch', input: { title: 'Abbruch', properties: [{ guid: A, property: 'Status', value: 'Abbruch' }], steps: [] }, changes: [row()], leftOutRows: [], undoSteps: [], outcome: null, ...over,
})
const modify = (fields: Record<string, unknown>) => ({ command: 'elements_modify_walls', params: { wallsWithDetails: [{ elementId: { guid: A }, ...fields }] } })
const states = (details: Record<string, unknown>) => new Map([[guidKey(A), { type: 'Wall', details }]])
const restored = (fields: Record<string, unknown>, details: Record<string, unknown>) => {
  const steps = undoStepsFor([modify(fields)], states(details))
  return steps && (steps[0].params.wallsWithDetails as unknown[])[0]
}

describe('undoStepsFor', () => {
  it('gives back the former build together with the structure it belongs to', () => {
    expect(restored({ structureType: 'Composite', compositeId: 'c2' }, { structureType: 'Basic', buildingMaterialId: 'm1', begThickness: 0.2, endThickness: 0.2 })).toEqual({
      elementId: { guid: A }, structureType: 'Basic', buildingMaterialId: 'm1', thickness: 0.2,
    })
  })

  it('hangs a wall back on its story instead of fixing its height', () => {
    expect(restored({ height: 3 }, { height: 2.8, relativeTopStory: 1, topOffset: -0.2, bottomOffset: 0 })).toEqual({
      elementId: { guid: A }, relativeTopStory: 1, topOffset: -0.2, bottomOffset: 0,
    })
  })

  it('has no way back for a value it does not know', () => {
    expect(restored({ something: 1 }, {})).toBeNull()
  })
})

it('remembers nothing for commands that cannot be undone from values', () => {
  expect(elementsToRemember([{ command: 'elements_move_elements', params: { elements: [{ elementId: { guid: A } }] } }])).toBeNull()
  expect(elementsToRemember([modify({ height: 3 })])).toEqual([A])
})

describe('inverseOf', () => {
  it('sets every property back to what it was', () => {
    expect(inverseOf(applied())).toMatchObject({ input: { title: '↩ Abbruch', properties: [{ guid: A, property: 'Status', value: 'Bestand' }], steps: [] } })
  })

  it('gives a calculated or default value back to where it came from, also when it was empty', () => {
    const change = applied({ changes: [row({ before: 'T2.01', beforeStatus: 'calculated' }), row({ field: 'Nummer', before: null, beforeStatus: 'default' })] })
    expect(inverseOf(change)).toMatchObject({
      input: { properties: [{ guid: A, property: 'Status', useDefault: true }, { guid: A, property: 'Nummer', useDefault: true }] },
    })
    expect(inverseOf(applied({ changes: [row({ beforeStatus: 'own' })] }))).toMatchObject({ input: { properties: [{ value: 'Bestand' }] } })
  })

  it('deletes what the change created', () => {
    const steps = [{ command: 'elements_create_walls', params: { walls: [{}] } }]
    const change = applied({ input: { title: 'Neu', properties: [], steps }, changes: [row({ action: 'create', field: null })], undoSteps: null })
    expect(inverseOf(change)).toMatchObject({ created: [A], input: { steps: [{ command: 'elements_delete_elements' }] } })
  })

  it('says why there is no way back', () => {
    expect(inverseOf(applied({ changes: [row({ action: 'delete' })] }))).toBe('deleted_elements')
    expect(inverseOf(applied({ outcome: { alsoChanged: [row({ action: 'delete' })] } }))).toBe('deleted_elements')
    expect(inverseOf(applied({ changes: [row({ before: null })] }))).toBe('former_values_unknown')
    expect(inverseOf(applied({ input: { title: 'T', properties: [], steps: [modify({ height: 3 })] }, changes: [row({ action: 'modify' })], undoSteps: null }))).toBe('former_values_unknown')
  })
})

it('names what writing the former values did not bring back, and nothing Archicad undid itself', () => {
  const composite = row({ action: 'modify', field: 'compositeId' })
  const along = ['referenceLineLocation', 'revealDepthFromSide'].map((field) => row({ action: 'modify', field }))
  const change = applied({ changes: [composite], outcome: { alsoChanged: along } })
  expect(changedAlongAndNotRestored(change, { changes: [composite], outcome: { alsoChanged: [along[1]] } })).toEqual(['referenceLineLocation'])
  expect(changedAlongAndNotRestored(change, { changes: [], outcome: null })).toEqual([])
  expect(changedAlongAndNotRestored(change, undefined)).toEqual([])
})

it('tells an edited element from one that is as the change left it, or as it was before', () => {
  const after = [modify({ height: 3 })]
  const before = [modify({ height: 2.8 })]
  expect(stepsNow(after, before, states({ height: 3 }))).toEqual({ edited: [], allFormer: false })
  expect(stepsNow(after, before, states({ height: 2.8 }))).toEqual({ edited: [], allFormer: true })
  expect(stepsNow(after, before, states({ height: 5 }))).toEqual({ edited: [guidKey(A)], allFormer: false })
})

it('takes the rounding of the program for the same value', () => {
  expect(sameValue(0.3, 0.30000000001)).toBe(true)
  expect(sameValue(0.3, 0.31)).toBe(false)
  expect(sameValue(A, A.toUpperCase())).toBe(true)
  expect(sameValue('Ei', 'EI')).toBe(false)
})
