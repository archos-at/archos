import { describe, expect, it } from 'vitest'
import { conflictsOf, differenceOf, guidSet, withoutElements } from './change-selection'
import type { CadChangeInput, CadChangeRow } from './wire'

const [A, B] = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002']
const row = (over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: A, type: 'Wall', elementId: 'W-1', story: 0, action: 'set', field: 'Status', before: 'Bestand', after: 'Abbruch', ...over,
})
const walls = (...guids: string[]) => ({ wallsWithDetails: guids.map((guid) => ({ elementId: { guid }, height: 3 })) })
const input = (over: Partial<CadChangeInput> = {}): CadChangeInput => ({ title: 'T', properties: [], steps: [], ...over })

describe('an element the person takes out of a change', () => {
  it('leaves its properties and commands, whatever the case of its GUID', () => {
    const whole = input({
      properties: [{ guid: A, property: 'Status', value: 'x' }, { guid: B, property: 'Status', value: 'x' }],
      steps: [{ command: 'elements_modify_walls', params: walls(A, B) }],
    })
    expect(withoutElements(whole, guidSet([A.toUpperCase()]))).toEqual(
      input({ properties: [{ guid: B, property: 'Status', value: 'x' }], steps: [{ command: 'elements_modify_walls', params: walls(B) }] })
    )
  })

  it('cannot be cut from a command that names it elsewhere, or that a later command counts on', () => {
    const grouped = [{ command: 'elements_group', params: { elements: [{ elementId: { guid: B }, with: A }] } }]
    const chained = [
      { command: 'elements_modify_walls', params: walls(A, B) },
      { command: 'elements_modify_doors', params: { doors: [{ elementId: { resultOf: 0 } }] } },
    ]
    expect(withoutElements(input({ steps: grouped }), guidSet([A]))).toBe('inseparable')
    expect(withoutElements(input({ steps: chained }), guidSet([A]))).toBe('inseparable')
  })
})

describe('what moved on since the preview', () => {
  it('is nothing for the same rows in another order, nor a value Archicad works out along with the change', () => {
    const rows = [row(), row({ guid: B })]
    const head = row({ guid: B, type: 'Window', action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '2.10', after: '2.80', follows: true })
    expect(differenceOf(rows, [...rows].reverse())).toEqual({ gone: [], fresh: [] })
    expect(differenceOf([row(), head], [row()])).toEqual({ gone: [], fresh: [] })
  })

  it('names the value that is another one now', () => {
    expect(conflictsOf(differenceOf([row()], [row({ before: 'Neu' })]))).toEqual([
      { guid: A, type: 'Wall', elementId: 'W-1', field: 'Status', seen: 'Bestand', now: 'Neu' },
    ])
  })
})
