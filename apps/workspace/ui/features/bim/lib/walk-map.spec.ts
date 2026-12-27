// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Drawing2D } from '@ifc-lite/drawing-2d'
import { offMap, onMap, walkMapOf, WALK_MAP_MAX } from './walk-map'

function storey(): Drawing2D {
  const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }]
  return {
    bounds: { min: { x: 0, y: 0 }, max: { x: 10, y: 5 } },
    cutPolygons: [{ polygon: { outer: square, holes: [] }, entityId: 1, ifcType: 'IfcWall', modelIndex: 0, isCut: true }],
    lines: [
      { line: { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, category: 'cut', visibility: 'visible', entityId: 1 },
      { line: { start: { x: 1, y: 1 }, end: { x: 2, y: 2 } }, category: 'projection', visibility: 'visible', entityId: 2 },
    ],
    planSymbols: [{ kind: 'door', entityId: 3, ifcType: 'IfcDoor', modelIndex: 0, lines: [{ start: { x: 5, y: 5 }, end: { x: 6, y: 4 } }] }],
  } as unknown as Drawing2D
}

describe('walkMapOf', () => {
  it('fits the storey into the corner box, north up, keeping its proportions', () => {
    const map = walkMapOf(storey())!
    expect(map.width).toBe(WALK_MAP_MAX.width)
    expect(map.height).toBe(Math.ceil(5 * map.scale + 2 * WALK_MAP_MAX.padding))
    expect(onMap(map, 0, 0)).toEqual({ x: WALK_MAP_MAX.padding, y: WALK_MAP_MAX.padding })
    expect(onMap(map, 10, 5).y).toBeGreaterThan(onMap(map, 10, 0).y)
  })

  it('draws the cut and the door swings, not what lies below', () => {
    const map = walkMapOf(storey())!
    expect(map.fill.match(/M/g)).toHaveLength(1)
    expect(map.ink.match(/M/g)).toHaveLength(2)
  })

  it('turns a point on the map back into the world point it shows', () => {
    const map = walkMapOf(storey())!
    const at = onMap(map, 7.5, 3.25)
    const back = offMap(map, at.x, at.y)
    expect(back.x).toBeCloseTo(7.5)
    expect(back.z).toBeCloseTo(3.25)
  })

  it('has nothing to show for an empty storey', () => {
    expect(walkMapOf({ ...storey(), bounds: { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } } })).toBeNull()
  })
})
