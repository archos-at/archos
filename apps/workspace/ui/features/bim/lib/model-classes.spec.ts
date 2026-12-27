// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { classmates, isolationOf, namedClass } from './model-classes'
import type { BimViewerElement } from './model-index'

const el = (expressId: number, ifcType: string, storeyName: string): BimViewerElement => ({
  globalId: `g${expressId}`,
  expressId,
  ifcType,
  name: `E${expressId}`,
  storeyName,
})

const ELEMENTS = [
  el(1, 'IfcDoor', 'EG'),
  el(2, 'IfcDoor', 'EG'),
  el(3, 'IfcDoor', 'OG'),
  el(4, 'IfcWallStandardCase', 'EG'),
  el(5, 'IfcWall', 'EG '),
  el(6, 'IfcFlowTerminal', 'EG'),
]

describe('model classes', () => {
  it('names the classes a reader knows, and leaves the rest to their type', () => {
    expect(namedClass('IfcDoor')).toBe('Door')
    expect(namedClass('IfcFlowTerminal')).toBeNull()
    expect(namedClass('IfcFurniture')).toBe('FurnishingElement')
  })

  it('finds the classmates on the floor in view, or in the whole model', () => {
    expect(classmates(ELEMENTS, 'IfcDoor', 'EG')).toEqual([1, 2])
    expect(classmates(ELEMENTS, 'IfcDoor', null)).toEqual([1, 2, 3])
    expect(classmates(ELEMENTS, 'IfcWall', 'eg')).toEqual([4, 5])
  })

  it('says what was isolated: a class, one element, or some', () => {
    expect(isolationOf(ELEMENTS, null, 'EG')).toBeNull()
    expect(isolationOf(ELEMENTS, new Set([1, 2, 3]), 'EG')).toEqual({ kind: 'class', ifcType: 'IfcDoor', count: 2 })
    expect(isolationOf(ELEMENTS, new Set([1, 2, 3]), 'OG')).toEqual({ kind: 'class', ifcType: 'IfcDoor', count: 1 })
    expect(isolationOf(ELEMENTS, new Set([1, 2]), 'EG')).toEqual({ kind: 'some', count: 2 })
    expect(isolationOf(ELEMENTS, new Set([5]), 'EG')).toEqual({ kind: 'one', element: ELEMENTS[4] })
    expect(isolationOf(ELEMENTS, new Set([1, 5]), 'EG')).toEqual({ kind: 'some', count: 2 })
    expect(isolationOf(ELEMENTS, new Set([1]), 'EG')).toEqual({ kind: 'one', element: ELEMENTS[0] })
  })
})
