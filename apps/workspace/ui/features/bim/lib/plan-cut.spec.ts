import { describe, expect, it } from 'vitest'
import type { MeshData } from '@ifc-lite/geometry'
import { SectionCutter } from '@ifc-lite/drawing-2d'
import {
  capPolygons,
  CUT_FILL,
  OPENING_FILL,
  capStyle,
  meshesAcross,
  recededColours,
  selectedCapHighlight,
  withReceded,
} from './plan-cut'

/** An axis-aligned box from `min` to `max`, as the geometry stream delivers one: twelve triangles. */
function box(
  expressId: number,
  ifcType: string,
  min: [number, number, number],
  max: [number, number, number],
  color: [number, number, number, number] = [0.8, 0.4, 0.2, 1]
): MeshData {
  const [x0, y0, z0] = min
  const [x1, y1, z1] = max
  const corners = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ]
  const faces = [
    [0, 1, 2, 0, 2, 3], [4, 6, 5, 4, 7, 6], [0, 4, 5, 0, 5, 1],
    [3, 2, 6, 3, 6, 7], [0, 3, 7, 0, 7, 4], [1, 5, 6, 1, 6, 2],
  ].flat()
  return {
    expressId,
    ifcType,
    positions: new Float32Array(corners.flat()),
    normals: new Float32Array(corners.length * 3),
    indices: new Uint32Array(faces),
    color,
  } as MeshData
}

const visible = { hidden: null, isolated: null }

describe('the meshes a plan cut passes through', () => {
  const wall = box(1, 'IfcWall', [0, 0, 0], [5, 3, 0.3])
  const slab = box(2, 'IfcSlab', [0, -0.3, 0], [5, 0, 5])
  const room = box(3, 'IfcSpace', [0, 0, 0], [5, 3, 5])
  const upstairs = box(4, 'IfcWall', [0, 3, 0], [5, 6, 0.3])

  it('are the solids spanning its height, never a room volume', () => {
    expect(meshesAcross([wall, slab, room, upstairs], 'y', 1, visible)).toEqual([wall])
  })

  it('leave out what the reader hid, and keep only what they isolated', () => {
    expect(meshesAcross([wall, upstairs], 'y', 4, { hidden: new Set([4]), isolated: null })).toEqual([])
    expect(meshesAcross([wall, slab], 'y', -0.1, { hidden: null, isolated: new Set([1]) })).toEqual([])
  })

  it('are placed by their own origin', () => {
    const lifted = { ...box(5, 'IfcColumn', [0, 0, 0], [0.3, 3, 0.3]), origin: [0, 10, 0] } as MeshData
    expect(meshesAcross([lifted], 'y', 1, visible)).toEqual([])
    expect(meshesAcross([lifted], 'y', 11, visible)).toEqual([lifted])
  })

  it('of a building section are the solids spanning its depth', () => {
    expect(meshesAcross([wall, slab, room], 'z', 2, visible)).toEqual([slab])
    expect(meshesAcross([wall, slab, upstairs], 'x', 2.5, visible)).toEqual([wall, slab, upstairs])
  })
})

describe('the cut faces', () => {
  it('fill a cut wall with its footprint, a door in the sheet and a room not at all', () => {
    const wall = box(1, 'IfcWall', [0, 0, 0], [5, 3, 0.3])
    const door = box(2, 'IfcDoor', [6, 0, 0], [7, 2.1, 0.3])
    const room = box(3, 'IfcSpace', [0, 0, 0], [5, 3, 5])
    const cut = new SectionCutter({ axis: 'y', position: 1, flipped: false }).cutMeshes([wall, door, room])
    const polygons = capPolygons(cut.polygons, 'light')

    expect(polygons.map((polygon) => polygon.expressId).sort()).toEqual([1, 2])
    const wallFace = polygons.find((polygon) => polygon.expressId === 1)
    expect(wallFace?.color).toBeUndefined()
    const xs = wallFace?.polygon.outer.map((point) => point.x) ?? []
    const ys = wallFace?.polygon.outer.map((point) => point.y) ?? []
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([0, 5, 0, expect.closeTo(0.3, 5)])
    expect(polygons.find((polygon) => polygon.expressId === 2)?.color).toEqual(OPENING_FILL.light)
  })

  it('are solid ink, and the picked element’s face the selected grey', () => {
    expect(capStyle('dark')).toEqual({ fillColor: CUT_FILL.dark, strokeColor: CUT_FILL.dark, pattern: 'solid' })
    expect(selectedCapHighlight(null, 'light')).toBeNull()
    expect([...(selectedCapHighlight(7, 'light')?.keys() ?? [])]).toEqual(['*:7'])
  })
})

describe('what lies below the cut', () => {
  it('recedes paler and greyer toward the page', () => {
    const [r, g, b] = recededColours([box(1, 'IfcWall', [0, 0, 0], [1, 1, 1], [0.8, 0.2, 0.1, 1])], 'light').get(1) ?? [0, 0, 0]
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.7 * 0.4)
    expect(Math.min(r, g, b)).toBeGreaterThan(0.1)
  })

  it('recedes an element from the colour that covers most of it, not its first piece', () => {
    const frame = box(1, 'IfcFurniture', [0, 0, 0], [0.1, 0.1, 0.1], [1, 1, 1, 1])
    const cushions = [box(1, 'IfcFurniture', [0, 0, 0], [1, 1, 0.5], [0.2, 0.4, 0.8, 1]), box(1, 'IfcFurniture', [1, 0, 0], [2, 1, 0.5], [0.2, 0.4, 0.8, 1])]
    const [r, , b] = recededColours([frame, ...cushions], 'light').get(1) ?? [0, 0, 0]
    expect(b).toBeGreaterThan(r)
  })

  it('keeps the colours of anything with glass, which an override would draw opaque', () => {
    const frame = box(1, 'IfcWindow', [0, 0, 0], [1, 1, 1])
    const glass = box(1, 'IfcWindow', [0, 0, 0], [1, 1, 1], [0.6, 0.8, 0.9, 0.3])
    const room = box(2, 'IfcSpace', [0, 0, 0], [1, 1, 1])
    expect(recededColours([frame, glass, room], 'light').size).toBe(0)
  })

  it('gives way to the colours the caller paints', () => {
    const own = new Map([[1, [1, 0, 0, 1] as [number, number, number, number]]])
    const receded = new Map([
      [1, [0.5, 0.5, 0.5, 1] as [number, number, number, number]],
      [2, [0.6, 0.6, 0.6, 1] as [number, number, number, number]],
    ])
    expect(withReceded(own, receded)).toEqual(new Map([[1, [1, 0, 0, 1]], [2, [0.6, 0.6, 0.6, 1]]]))
    expect(withReceded(own, null)).toEqual(own)
    expect(withReceded(null, null)).toBeNull()
  })
})
