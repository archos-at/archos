// @disk-inputs: ../../packages/ifc-spatial-py/tests/fixtures/Ifc4_SampleHouse.ifc
/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { bound, meshesOf, partOf, pieceOf, shapeParts, unpacked, type ShapedElement } from './model-shape'
import { readShapePart, type ShapePart } from './model-shape-wire'

const HOUSE = join(process.cwd(), '../../packages/ifc-spatial-py/tests/fixtures/Ifc4_SampleHouse.ifc')

const square = (y: number, up: number) => ({
  expressId: 1,
  positions: new Float32Array([0, y, 0, 1, y, 0, 1, y, 1, 0, y, 1]),
  normals: new Float32Array([0, up, 0, 0, up, 0, 0, up, 0, 0, up, 0]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  color: [1, 1, 1, 1] as [number, number, number, number],
})

describe('one element’s shape', () => {
  it('turns its triangles to face outward, and draws no line across a flat face', () => {
    for (const up of [1, -1]) {
      const piece = pieceOf(square(0, up))
      const [a, b, c] = piece?.triangles ?? []
      const at = (corner: number, axis: number) => piece?.points[corner * 3 + axis] ?? 0
      const upward = (at(b!, 2) - at(a!, 2)) * (at(c!, 0) - at(a!, 0)) - (at(b!, 0) - at(a!, 0)) * (at(c!, 2) - at(a!, 2))
      expect(Math.sign(upward)).toBe(up)
      expect(piece?.edges).toHaveLength(8)
    }
  })
})

describe('a mesh of more points than sixteen bits count', () => {
  it('is drawn like any other', () => {
    const steps = 300
    const positions = new Float32Array(steps * steps * 3)
    const indices: number[] = []
    for (let z = 0; z < steps; z += 1) {
      for (let x = 0; x < steps; x += 1) {
        const at = z * steps + x
        positions.set([x, 0, z], at * 3)
        if (x + 1 < steps && z + 1 < steps) indices.push(at, at + steps, at + 1, at + 1, at + steps, at + steps + 1)
      }
    }
    const terrain = { expressId: 7, positions, normals: new Float32Array(positions.length), indices: Uint32Array.from(indices), color: [1, 1, 1, 1] as [number, number, number, number] }
    const site: ShapedElement = { globalId: 'site', ifcType: 'IfcSite', name: null, storeyName: null }

    const [drawn] = shapeParts([terrain, square(0, 1)], new Map([[7, site]]))
    const parts = readShapePart(unpacked(drawn!))

    expect(parts.elements.map((element) => element.ifcType)).toContain('IfcSite')
    expect(parts.vertices).toBe(steps * steps)
    expect(parts.triangles.at(-1)).toBeGreaterThan(65_535)
    expect(parts).toMatchObject({ parts: 2, leftOut: 0 })
  })
})

describe('a model’s shape', () => {
  let elements: Map<number, ShapedElement>
  let part: ShapePart
  let file: Uint8Array

  beforeAll(async () => {
    const source = readFileSync(HOUSE)
    const { extractIfcModel } = await import('./extract')
    const index = await extractIfcModel(new Uint8Array(source).buffer, 'house.ifc', { elementLimit: 5_000 })
    elements = new Map(index.elements.map((element) => [element.expressId, element]))
    file = bound(shapeParts(await meshesOf(new Uint8Array(source)), elements))
    part = readShapePart(unpacked(partOf(file, 1)!))
  })

  it('names each element it draws as the model does, and every room', () => {
    const drawn = new Set(part.elements.map((element) => element.globalId))
    const rooms = [...elements.values()].filter((element) => element.ifcType === 'IfcSpace')
    expect(rooms.length).toBeGreaterThan(0)
    for (const room of rooms) expect(drawn).toContain(room.globalId)
    expect(part.elements.map((element) => element.ifcType)).not.toContain('IfcOpeningElement')
  })

  it('points every corner at an element and every triangle at a corner', () => {
    expect(part.parts).toBe(1)
    expect(Math.max(...part.triangles, ...part.lines)).toBeLessThan(part.vertices)
    for (let at = 3; at < part.corners.length; at += 4) expect(part.corners[at]).toBeLessThan(part.elements.length)
  })

  it('finds each storey’s floor inside the building, from the lowest up', () => {
    const floors = part.storeys.map((storey) => storey.floor)
    expect(floors.length).toBeGreaterThan(0)
    expect(floors).toEqual([...floors].sort((a, b) => a - b))
    for (const floor of floors) {
      expect(floor).toBeGreaterThanOrEqual(part.whole[1] - 0.01)
      expect(floor).toBeLessThan(part.whole[4])
    }
  })

  it('has no part past its last', () => {
    expect(partOf(file, 2)).toBeNull()
    expect(partOf(bound([]), 1)).toBeNull()
  })
})
