// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { elementName, modelMenuEntries, readableElementName, type ModelMenuActions, type ModelMenuState } from './model-menu'
import type { BimViewerElement } from './model-index'
import { modelViewOf, type ModelViewFacts } from './model-view-state'

const WALL: BimViewerElement = { globalId: 'g-w1', expressId: 21, ifcType: 'IfcWall', name: 'Aussenwand', storeyName: 'EG' }

const t = (key: string): string => key

const facts: ModelViewFacts = { measuring: false, pending: false, details: false, properties: false, marks: { open: false, draft: false, mark: false }, selected: false }
const resting: ModelMenuState = { view: modelViewOf(facts), measurements: 0, edited: false, isolatedAlone: null, section: false, classmates: null }

function actions(): ModelMenuActions {
  return {
    properties: vi.fn(),
    ask: vi.fn(),
    focus: vi.fn(),
    isolate: vi.fn(),
    selectMany: vi.fn(),
    hide: vi.fn(),
    box: vi.fn(),
    removeBox: vi.fn(),
    cutAt: vi.fn(),
    stopMeasuring: vi.fn(),
    clearMeasurements: vi.fn(),
    showEverything: vi.fn(),
    removeSection: vi.fn(),
    fit: vi.fn(),
  }
}

const read = (entries: ActionMenuEntry[]): string[] =>
  entries.map((entry) => (entry.type === 'item' ? entry.id : entry.type === 'label' ? `label:${entry.label}` : '|'))

const item = (entries: ActionMenuEntry[], id: string) => {
  const found = entries.find((entry) => entry.type === 'item' && entry.id === id)
  if (!found || found.type !== 'item') throw new Error(`no ${id}`)
  return found
}

describe('an element’s name on screen', () => {
  it('drops the element id Revit writes after the type', () => {
    expect(readableElementName('Basic Wall:Wall-Ext_102Bwk-75Ins-100LBlk-12P:285330')).toBe('Basic Wall: Wall-Ext_102Bwk-75Ins-100LBlk-12P')
    expect(readableElementName('Doors_ExtDbl_Flush:1810x2110mm:285860')).toBe('Doors_ExtDbl_Flush: 1810x2110mm')
  })

  it('says a family once when its type repeats it', () => {
    expect(readableElementName('Chair - Dining:Chair - Dining:289769')).toBe('Chair - Dining')
  })

  it('leaves every other name as it was written', () => {
    expect(readableElementName('1 - Living room')).toBe('1 - Living room')
    expect(readableElementName('Raum:12')).toBe('Raum:12')
    expect(readableElementName('Achse A:B')).toBe('Achse A:B')
    expect(readableElementName('  ')).toBeNull()
  })

  it('falls back to the class when the element has no name', () => {
    expect(elementName({ name: null, ifcType: 'IfcWallStandardCase' })).not.toBe('')
  })
})

describe('the model context menu', () => {
  it('names the element, offers what can be done with it, then the whole view', () => {
    const entries = modelMenuEntries(resting, { x: 0, y: 0, element: WALL, atMetres: 2.4 }, actions(), t)
    expect(read(entries)).toEqual([
      'label:Aussenwand · EG',
      'properties',
      'ask',
      '|',
      'focus',
      'isolate',
      'box',
      'hide',
      'cut',
      '|',
      'fit',
    ])
  })

  it('boxes the clicked element, and offers to remove the box once it is boxed', () => {
    const calls = actions()
    const entries = modelMenuEntries(resting, { x: 0, y: 0, element: WALL, atMetres: 2.4 }, calls, t)
    item(entries, 'box').onSelect?.()
    expect(calls.box).toHaveBeenCalledWith(21)

    const boxed = modelMenuEntries({ ...resting, boxed: 21 }, { x: 0, y: 0, element: WALL, atMetres: 2.4 }, actions(), t)
    expect(item(boxed, 'box').label).toBe('menu.removeBox')
    expect(read(boxed)).not.toContain('remove-box')
  })

  it('offers to remove a box from anywhere else in the model', () => {
    const calls = actions()
    const entries = modelMenuEntries({ ...resting, boxed: 99 }, { x: 0, y: 0, element: null, atMetres: null }, calls, t)
    item(entries, 'remove-box').onSelect?.()
    expect(calls.removeBox).toHaveBeenCalled()
  })

  it('selects every element of the clicked class on its floor', () => {
    const calls = actions()
    const state = { ...resting, classmates: { label: 'Wände', count: 2, expressIds: [21, 22, 23] } }
    const entries = modelMenuEntries(state, { x: 0, y: 0, element: WALL, atMetres: 2.4 }, calls, t)
    expect(read(entries).slice(4, 7)).toEqual(['focus', 'isolate', 'select-class'])
    item(entries, 'select-class').onSelect?.()
    expect(calls.selectMany).toHaveBeenCalledWith([21, 22, 23])
  })

  it('cuts at the height that was clicked, and acts on the element that was clicked', () => {
    const calls = actions()
    const entries = modelMenuEntries(resting, { x: 0, y: 0, element: WALL, atMetres: 2.4 }, calls, t)
    item(entries, 'cut').onSelect?.()
    item(entries, 'hide').onSelect?.()
    expect(calls.cutAt).toHaveBeenCalledWith(2.4)
    expect(calls.hide).toHaveBeenCalledWith(21)
  })

  it('offers to undo an isolation from the element that is isolated', () => {
    const entries = modelMenuEntries({ ...resting, isolatedAlone: 21 }, { x: 0, y: 0, element: WALL, atMetres: null }, actions(), t)
    expect(item(entries, 'isolate').label).toBe('menu.unisolate')
  })

  it('leaves out asking where nobody can be asked', () => {
    const entries = modelMenuEntries(resting, { x: 0, y: 0, element: WALL, atMetres: null }, { ...actions(), ask: null }, t)
    expect(read(entries)).not.toContain('ask')
  })

  it("offers only the view on empty space, with what undoes the reader's own changes", () => {
    const entries = modelMenuEntries({ ...resting, edited: true, section: true }, { x: 0, y: 0, element: null, atMetres: null }, actions(), t)
    expect(read(entries)).toEqual(['show-everything', 'remove-section', 'fit'])
  })

  it('finishes the tool in hand while measuring, as right-click does in CAD', () => {
    const entries = modelMenuEntries({ ...resting, view: modelViewOf({ ...facts, measuring: true }), measurements: 2 }, { x: 0, y: 0, element: WALL, atMetres: 1 }, actions(), t)
    expect(read(entries)).toEqual(['measure-stop', 'measure-clear'])
  })
})
