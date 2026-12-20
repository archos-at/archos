/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { focusElementOf, focusPassageOf, focusRegionOf } from './canvas-bridge'

describe('focusRegionOf', () => {
  it('sends a drawn frame as its four corners, clockwise from top left', () => {
    expect(focusRegionOf({ page: 2, x: 0.1, y: 0.25, w: 0.5, h: 0.5, annotation_id: 'a' })).toEqual({
      page: 2,
      points: [
        [0.1, 0.25],
        [0.6, 0.25],
        [0.6, 0.75],
        [0.1, 0.75],
      ],
      annotation_id: 'a',
    })
  })

  it('keeps every corner on its page when rounding overshot the edge', () => {
    const region = focusRegionOf({ page: 2, x: 0.8001, y: 0.25, w: 0.2, h: 0.75004 })

    for (const [x, y] of region.points) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(1)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(1)
    }
    expect(region).not.toHaveProperty('annotation_id')
  })
})

describe('focusElementOf', () => {
  const door = { globalId: '2O2Fr$t4X7Zf8NOew3FLOH', name: '  Tür T03 ', ifcClass: 'IfcDoor', storey: 'EG' }

  it('sends an element by its GlobalId, with what the model calls it', () => {
    expect(focusElementOf(door)).toEqual({ global_id: '2O2Fr$t4X7Zf8NOew3FLOH', name: 'Tür T03', ifc_class: 'IfcDoor', storey: 'EG' })
  })

  it('leaves out what the server would refuse rather than lose the question', () => {
    expect(focusElementOf({ ...door, globalId: 'g-w1' })).toBeNull()
    expect(focusElementOf({ ...door, ifcClass: 'IFCDOOR!', name: ' ', storey: 'x'.repeat(300) })).toEqual({
      global_id: '2O2Fr$t4X7Zf8NOew3FLOH',
      name: null,
      ifc_class: null,
      storey: 'x'.repeat(200),
    })
  })
})

describe('focusPassageOf', () => {
  it('sends a passage trimmed, cut to what the server takes, and nothing for blank text', () => {
    expect(focusPassageOf({ text: '  § 3 Abs. 2 \n' })).toEqual({ text: '§ 3 Abs. 2' })
    expect(focusPassageOf({ text: 'ä'.repeat(2500) })?.text).toHaveLength(2000)
    expect(focusPassageOf({ text: ' \n ' })).toBeNull()
  })
})
