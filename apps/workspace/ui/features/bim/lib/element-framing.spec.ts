// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { buildingAmong, buildingDrawn, isAlignment, lookingDownOnto, overviewOnto } from './element-framing'

const bed = { min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 0.4, z: 1.6 } }
const fov = Math.PI / 4

const angleDown = (pose: ReturnType<typeof lookingDownOnto>) =>
  (Math.atan2(
    pose.position.y - pose.target.y,
    Math.hypot(pose.position.x - pose.target.x, pose.position.z - pose.target.z)
  ) *
    180) /
  Math.PI

describe('lookingDownOnto', () => {
  it('raises a shallow view to look down from 50 degrees, keeping the heading', () => {
    const pose = lookingDownOnto(
      bed,
      { position: { x: -10, y: 1, z: 0.8 }, target: { x: 1, y: 0.2, z: 0.8 } },
      fov,
      1.5
    )
    expect(angleDown(pose)).toBeCloseTo(50)
    expect(pose.position.x).toBeLessThan(pose.target.x)
    expect(pose.position.z).toBeCloseTo(pose.target.z)
    expect(pose.target).toEqual({ x: 1, y: 0.2, z: 0.8 })
  })

  it('keeps a view that already looks down steeply', () => {
    const pose = lookingDownOnto(
      bed,
      { position: { x: 0, y: 20, z: 5 }, target: { x: 0, y: 0, z: 0 } },
      fov,
      1.5
    )
    expect(angleDown(pose)).toBeCloseTo(75.96, 1)
  })

  it('stands far enough off that the element fills only part of the view', () => {
    const pose = lookingDownOnto(
      bed,
      { position: { x: 0, y: 5, z: 5 }, target: { x: 0, y: 0, z: 0 } },
      fov,
      1.5
    )
    const distance = Math.hypot(pose.position.x - 1, pose.position.y - 0.2, pose.position.z - 0.8)
    const radius = Math.hypot(2, 0.4, 1.6) / 2
    expect(radius / distance).toBeCloseTo(Math.sin(fov / 2) / 3.5)
  })
})

describe('overviewOnto', () => {
  const house = { min: { x: -9, y: 0, z: -6 }, max: { x: 8, y: 4, z: 3 } }

  it('stands south-east above the house, with the sphere around it inside the field and a small margin', () => {
    const { position, target } = overviewOnto(house, Math.PI / 4, 1.6)
    const distance = Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)
    const radius = Math.hypot(17, 4, 9) / 2
    expect(position.x).toBeGreaterThan(target.x)
    expect(position.z).toBeGreaterThan(target.z)
    expect((radius * 1.15) / distance).toBeCloseTo(Math.sin(Math.PI / 8))
  })

  it('backs off on a portrait screen, where the field across is the narrower', () => {
    const across = (aspect: number) => {
      const { position, target } = overviewOnto(house, Math.PI / 4, aspect)
      return Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)
    }
    expect(across(0.5)).toBeGreaterThan(across(1.6))
  })
})

describe('isAlignment', () => {
  it('tells a railway from a house', () => {
    expect(isAlignment({ min: { x: 0, y: 0, z: 0 }, max: { x: 900, y: 0.8, z: 12 } })).toBe(true)
    expect(isAlignment({ min: { x: 0, y: 0, z: 0 }, max: { x: 17, y: 4, z: 9 } })).toBe(false)
  })
})

describe('buildingAmong', () => {
  const element = (expressId: number, ifcType: string) => ({ globalId: `g-${expressId}`, expressId, ifcType, name: null, storeyName: null })
  const plot = element(1, 'IfcGeographicElement')
  const street = element(2, 'IfcCivilElement')
  const wall = element(3, 'IfcWall')
  const upstairs = element(4, 'IfcWindow')

  it('is the house, without its plot and its street', () => {
    expect(buildingAmong([plot, street, wall, upstairs], null)).toEqual(new Set([3, 4]))
  })

  it('stays inside the storey that is shown', () => {
    expect(buildingAmong([plot, street, wall, upstairs], new Set([1, 3]))).toEqual(new Set([3]))
  })

  it('is everything shown in a model without a building', () => {
    expect(buildingAmong([plot, street], null)).toBeNull()
    expect(buildingAmong([plot, street, wall], new Set([1]))).toEqual(new Set([1]))
  })
})

describe('buildingDrawn', () => {
  it('finds the house among the drawn bodies of a file nobody has read', () => {
    expect(buildingDrawn([{ expressId: 1, ifcType: 'IfcGeographicElement' }, { expressId: 3, ifcType: 'IfcWall' }, { expressId: 5 }])).toEqual(new Set([3]))
  })

  it('claims none where nothing stands as a building', () => {
    expect(buildingDrawn([{ expressId: 1, ifcType: 'IfcGeographicElement' }])).toBeNull()
  })
})
