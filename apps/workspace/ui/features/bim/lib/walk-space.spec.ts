// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { constrained, WalkSpace, type SolidMesh } from './walk-space'

let nextId = 1

function floor(x0: number, z0: number, x1: number, z1: number, y: number, ifcType = 'IfcSlab'): SolidMesh {
  return {
    expressId: nextId++,
    ifcType,
    positions: new Float32Array([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  }
}

function wall(x0: number, z0: number, x1: number, z1: number, ifcType = 'IfcWall'): SolidMesh {
  return {
    expressId: nextId++,
    ifcType,
    positions: new Float32Array([x0, 0, z0, x1, 0, z1, x1, 3, z1, x0, 3, z0]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  }
}

const ground = floor(-10, -10, 10, 10, 0)
const eastWall = wall(1, -10, 1, 10)

/** The same mesh as the geometry kernel hands it over: its positions relative to an origin of its own. */
function storedAround(origin: [number, number, number], mesh: SolidMesh): SolidMesh {
  return { ...mesh, origin, positions: mesh.positions.map((value, index) => value - origin[index % 3]!) }
}

describe('WalkSpace.floorBelow', () => {
  it('finds the slab under the feet and not the ceiling above them', () => {
    const space = new WalkSpace([ground, floor(-10, -10, 10, 10, 3)])
    expect(space.floorBelow(0, 0, 0)).toBeCloseTo(0)
  })

  it('takes a tread a step up, and nothing when the drop is too deep', () => {
    const space = new WalkSpace([ground, floor(0.5, -1, 1, 1, 0.17)])
    expect(space.floorBelow(0.7, 0, 0)).toBeCloseTo(0.17)
    expect(new WalkSpace([floor(-1, -1, 1, 1, -3)]).floorBelow(0, 0, 0)).toBeNull()
  })

  it('stands on a floor where its own origin puts it', () => {
    const upstairs = storedAround([40, 3, -25], floor(30, -35, 50, -15, 3.125))
    expect(new WalkSpace([upstairs]).floorBelow(41, -20, 3.2)).toBeCloseTo(3.125)
    expect(new WalkSpace([upstairs]).floorBelow(1, 5, 0.1)).toBeNull()
  })
})

describe('WalkSpace.slide', () => {
  const feet = { x: 0.8, y: 0, z: 0 }

  it('stops at a wall in front', () => {
    expect(new WalkSpace([ground, eastWall]).slide(feet, 0.1, 0)).toEqual({ dx: 0, dz: 0 })
  })

  it('slides along a wall met at an angle', () => {
    const step = new WalkSpace([ground, eastWall]).slide(feet, 0.1, 0.1)
    expect(step.dx).toBeCloseTo(0)
    expect(step.dz).toBeCloseTo(0.1)
  })

  it('meets a wall where its own origin puts it, and only there', () => {
    const farWall = storedAround([41, 1.5, -25], wall(41, -35, 41, -15))
    expect(new WalkSpace([farWall]).slide({ x: 40.8, y: 0, z: -20 }, 0.1, 0)).toEqual({ dx: 0, dz: 0 })
    expect(new WalkSpace([farWall]).slide({ x: -0.2, y: 0, z: 0 }, 0.1, 0)).toEqual({ dx: 0.1, dz: 0 })
  })

  it('walks through a door, a space and whatever is hidden', () => {
    expect(new WalkSpace([wall(1, -10, 1, 10, 'IfcDoor')]).slide(feet, 0.1, 0)).toEqual({ dx: 0.1, dz: 0 })
    expect(new WalkSpace([wall(1, -10, 1, 10, 'IfcSpace')]).slide(feet, 0.1, 0)).toEqual({ dx: 0.1, dz: 0 })
    const hidden = wall(1, -10, 1, 10)
    expect(new WalkSpace([hidden], (id) => id === hidden.expressId).slide(feet, 0.1, 0)).toEqual({ dx: 0.1, dz: 0 })
  })

  it('is not stopped by a floor it walks over', () => {
    expect(new WalkSpace([ground]).slide(feet, 0.1, 0)).toEqual({ dx: 0.1, dz: 0 })
  })
})

describe('constrained', () => {
  it('climbs onto a tread and keeps the view direction', () => {
    const space = new WalkSpace([ground, floor(0.5, -1, 1, 1, 0.17)])
    const from = { position: { x: 0.4, y: 1.6, z: 0 }, target: { x: 1.4, y: 1.6, z: 0 } }
    const to = { position: { x: 0.6, y: 1.6, z: 0 }, target: { x: 1.6, y: 1.6, z: 0 } }
    const pose = constrained(space, from, to)
    expect(pose.position.x).toBeCloseTo(0.6)
    expect(pose.position.y).toBeCloseTo(1.77)
    expect(pose.target.y).toBeCloseTo(1.77)
    expect(pose.target.x - pose.position.x).toBeCloseTo(1)
  })
})
