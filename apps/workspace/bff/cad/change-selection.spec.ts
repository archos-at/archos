import { describe, expect, it } from 'vitest'
import { conflictsOf, differenceOf, elementsIn, guidSet, isTiedTogether, namesOf, withoutElements } from './change-selection'
import type { CadChangeInput, CadChangeRow } from './wire'

const [A, B] = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002']
const row = (over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: A, type: 'Wall', elementId: 'W-1', story: 0, action: 'set', field: 'Status', before: 'Bestand', after: 'Abbruch', ...over,
})
const walls = (...guids: string[]) => ({ wallsWithDetails: guids.map((guid) => ({ elementId: { guid }, height: 3 })) })
const input = (over: Partial<CadChangeInput> = {}): CadChangeInput => ({ title: 'T', properties: [], steps: [], ...over })

describe('withoutElements', () => {
  it('takes an element out of properties and commands, whatever the case of its GUID', () => {
    const whole = input({
      properties: [{ guid: A, property: 'Status', value: 'x' }, { guid: B, property: 'Status', value: 'x' }],
      steps: [{ command: 'elements_modify_walls', params: walls(A, B) }],
    })
    expect(withoutElements(whole, guidSet([A.toUpperCase()]))).toEqual(
      input({ properties: [{ guid: B, property: 'Status', value: 'x' }], steps: [{ command: 'elements_modify_walls', params: walls(B) }] })
    )
  })

  it('drops a command nothing is left of', () => {
    expect(withoutElements(input({ steps: [{ command: 'elements_modify_walls', params: walls(A) }] }), guidSet([A]))).toEqual(input())
  })

  it('takes a layout out of its renaming, and a label out by the element it is for', () => {
    const rename = (guid: string) => ({ command: 'navigator_rename_navigator_item', params: { navigatorItemId: { guid }, newName: 'EG' } })
    const label = (guid: string) => ({ parentElementId: { guid }, text: 'EI 90' })
    const place = (...guids: string[]) => ({ command: 'elements_create_labels', params: { labelsData: guids.map(label) } })
    expect(withoutElements(input({ steps: [rename(A), rename(B)] }), guidSet([A]))).toEqual(input({ steps: [rename(B)] }))
    expect(withoutElements(input({ steps: [place(A, B)] }), guidSet([B]))).toEqual(input({ steps: [place(A)] }))
  })

  it('refuses to cut a command that names the element anywhere but in its own list', () => {
    const steps = [{ command: 'elements_group', params: { elements: [{ elementId: { guid: B }, with: A }] } }]
    expect(withoutElements(input({ steps }), guidSet([A]))).toBe('inseparable')
  })

  it('refuses to cut a change whose later command counts on an earlier one', () => {
    const steps = [
      { command: 'elements_modify_walls', params: walls(A, B) },
      { command: 'elements_modify_doors', params: { doors: [{ elementId: { resultOf: 0 } }] } },
    ]
    expect(withoutElements(input({ steps }), guidSet([A]))).toBe('inseparable')
  })
})

describe('differenceOf', () => {
  it('is empty for the same rows in another order', () => {
    const rows = [row(), row({ guid: B })]
    expect(differenceOf(rows, [...rows].reverse())).toEqual({ gone: [], fresh: [] })
  })

  it('names the value that is another one now', () => {
    expect(conflictsOf(differenceOf([row()], [row({ before: 'Neu' })]))).toEqual([
      { guid: A, type: 'Wall', elementId: 'W-1', field: 'Status', seen: 'Bestand', now: 'Neu' },
    ])
  })

  it('counts a value somebody already set as changed', () => {
    expect(conflictsOf(differenceOf([row()], []))).toMatchObject([{ seen: 'Bestand', now: 'Abbruch' }])
  })

  it('sees no drift in a value Archicad works out along with the change, which goes with the elements left out', () => {
    const head = row({ guid: B, type: 'Window', action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '2.10', after: '2.80', follows: true })
    expect(differenceOf([row(), head], [row()])).toEqual({ gone: [], fresh: [] })
    expect(differenceOf([row()], [row(), { ...head, after: '2.90' }])).toEqual({ gone: [], fresh: [] })
  })
})

describe('elementsIn', () => {
  const head = row({ action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '2.10', after: '2.80', follows: true })

  it('never counts what Archicad works out along with the change, not even on an element of its own', () => {
    expect(elementsIn([row(), head, { ...head, guid: B }])).toBe(1)
    expect(elementsIn([head])).toBe(0)
  })

  it('counts an element once whatever the case of its GUID, and a new one each', () => {
    expect(elementsIn([row(), row({ guid: A.toUpperCase(), field: 'Name' }), row({ guid: null, action: 'create' })])).toBe(2)
  })

  it('counts a new entry of the project only where nothing else stands in the model, and a step that names nothing never', () => {
    const composite = row({ guid: null, type: 'Composite', elementId: 'AW 30', action: 'create', field: null, kept: true })
    const view = row({ guid: null, type: null, elementId: 'Einreichung', action: 'create', field: 'Speichert den Ausschnitt.' })
    expect(elementsIn([row(), composite, view])).toBe(1)
    expect(elementsIn([composite, view])).toBe(1)
    expect(elementsIn([view])).toBe(0)
  })
})

it('calls the selection at fault when the element left out would change all the same', () => {
  const leftOut = guidSet([B])
  expect(isTiedTogether({ gone: [], fresh: [row({ guid: B, action: 'delete' })] }, input(), leftOut)).toBe(true)
  expect(isTiedTogether(differenceOf([row()], [row({ before: 'Neu' })]), input({ properties: [{ guid: A, property: 'Status', value: 'x' }] }), leftOut)).toBe(false)
})

it('names five elements and counts the rest', () => {
  expect(namesOf(Array.from({ length: 7 }, (_, at) => ({ type: 'Wall', elementId: `W-${at}` })))).toBe('W-0, W-1, W-2, W-3, W-4 and 2 more')
})
