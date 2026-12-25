import { describe, expect, it } from 'vitest'
import { guidKey } from './change-selection'
import { type AppliedChange, inverseOf, stepsNow } from './change-undo'
import type { CadChangeRow } from './wire'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const row = (over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: A, type: 'Wall', elementId: 'W-1', story: 0, action: 'set', field: 'Status', before: 'Bestand', after: 'Abbruch', ...over,
})
const applied = (over: Partial<AppliedChange> = {}): AppliedChange => ({
  title: 'Abbruch', input: { title: 'Abbruch', properties: [{ guid: A, property: 'Status', value: 'Abbruch' }], steps: [] }, changes: [row()], leftOutRows: [], undoSteps: [], outcome: null, ...over,
})
const modify = (fields: Record<string, unknown>) => ({ command: 'elements_modify_walls', params: { wallsWithDetails: [{ elementId: { guid: A }, ...fields }] } })

describe('taking a change back', () => {
  it('sets every property back to what it was, and a calculated one back to its formula', () => {
    expect(inverseOf(applied())).toMatchObject({ input: { title: '↩ Abbruch', properties: [{ guid: A, property: 'Status', value: 'Bestand' }], steps: [] } })
    const calculated = applied({ changes: [row({ before: 'T2.01', beforeStatus: 'calculated' })] })
    expect(inverseOf(calculated)).toMatchObject({ input: { properties: [{ guid: A, property: 'Status', useDefault: true }] } })
  })

  it('deletes what the change created', () => {
    const steps = [{ command: 'elements_create_walls', params: { walls: [{}] } }]
    const change = applied({ input: { title: 'Neu', properties: [], steps }, changes: [row({ action: 'create', field: null })], undoSteps: null })
    expect(inverseOf(change)).toMatchObject({ created: [A], input: { steps: [{ command: 'elements_delete_elements' }] } })
  })

  it('says why there is no way back instead of guessing one', () => {
    expect(inverseOf(applied({ changes: [row({ action: 'delete' })] }))).toBe('deleted_elements')
    expect(inverseOf(applied({ changes: [row({ before: null })] }))).toBe('former_values_unknown')
  })

  it('tells an element somebody edited since from one as the change left it, or as it was before', () => {
    const states = (details: Record<string, unknown>) => new Map([[guidKey(A), { type: 'Wall', details }]])
    const [after, before] = [[modify({ height: 3 })], [modify({ height: 2.8 })]]
    expect(stepsNow(after, before, states({ height: 3 }))).toEqual({ edited: [], allFormer: false })
    expect(stepsNow(after, before, states({ height: 2.8 }))).toEqual({ edited: [], allFormer: true })
    expect(stepsNow(after, before, states({ height: 5 }))).toEqual({ edited: [guidKey(A)], allFormer: false })
  })
})
