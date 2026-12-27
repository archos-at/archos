// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { BimViewerElement } from './model-index'
import { renumberedVisibility, renumbering } from './renumbering'

const element = (globalId: string, expressId: number): BimViewerElement => ({ globalId, expressId, ifcType: 'IfcWall', name: null, storeyName: null })
const renumber = renumbering([element('a', 1), element('b', 2), element('gone', 3)], [element('b', 10), element('a', 11)])

describe('what a reader hid or picked, in a file that numbers its elements anew', () => {
  it('follows the element, not the number', () => {
    expect(renumberedVisibility({ hidden: new Set([1, 3]), isolated: new Set([2]), boxed: 2 }, renumber)).toEqual({
      hidden: new Set([11]),
      isolated: new Set([10]),
      boxed: 10,
    })
  })

  it('shows the model again when nothing that was isolated or boxed is left', () => {
    expect(renumberedVisibility({ hidden: new Set(), isolated: new Set([3]), boxed: 3 }, renumber)).toEqual({ hidden: new Set(), isolated: null, boxed: null })
  })
})
