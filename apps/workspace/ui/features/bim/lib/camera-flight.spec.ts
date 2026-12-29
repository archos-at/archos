import { describe, expect, it } from 'vitest'
import { alongFlight, standoffAsLargeAsParallel, heldWhileWidening, settling, steppedForLens, type FlightPose } from './camera-flight'

const pose = (distance: number): FlightPose => ({ position: { x: 0, y: distance, z: 0 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: -1 } })

describe('settling', () => {
  it('starts and ends at rest', () => {
    expect([settling(0), settling(1)]).toEqual([0, 1])
    expect(settling(0.02)).toBeLessThan(0.02)
    expect(1 - settling(0.98)).toBeLessThan(0.02)
  })
})

describe('standoffAsLargeAsParallel', () => {
  it('sees the same half height at the target', () => {
    const position = standoffAsLargeAsParallel(pose(80), 5, Math.PI / 2)
    expect(position.y).toBeCloseTo(5)
  })
})

describe('heldWhileWidening', () => {
  it('follows half of what the stage gained, so the picture stays put', () => {
    const plan = { ...pose(80), up: { x: 0, y: 0, z: -1 } }
    const held = heldWhileWidening(plan, 5, { height: 500, before: 600, now: 1000 })
    expect(held.target.x - plan.target.x).toBeCloseTo(4)
    expect(held.position.x - plan.position.x).toBeCloseTo(4)
  })
})

describe('steppedForLens', () => {
  it('moves the camera against the shift, so what stood left of centre stays left of centre', () => {
    const stepped = steppedForLens(pose(80), 10, -0.4)
    expect(stepped.target.x).toBeCloseTo(4)
    expect(stepped.position.x).toBeCloseTo(4)
    expect(stepped.position.y).toBeCloseTo(80)
  })

  it('moves along the screen of a view from a corner, not along one axis of the world', () => {
    const corner = { position: { x: 10, y: 10, z: 10 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } }
    const stepped = steppedForLens(corner, 10, 0.5)
    expect(stepped.target.x).toBeCloseTo(-5 / Math.SQRT2)
    expect(stepped.target.y).toBeCloseTo(0)
    expect(stepped.target.z).toBeCloseTo(5 / Math.SQRT2)
  })
})

describe('alongFlight', () => {
  it('starts and arrives exactly', () => {
    expect(alongFlight(pose(2), pose(32), 0).position.y).toBeCloseTo(2)
    expect(alongFlight(pose(2), pose(32), 1)).toEqual(pose(32))
  })

  it('changes the size of things by the same factor in every step', () => {
    const [a, b, c] = [0.25, 0.5, 0.75].map((share) => alongFlight(pose(2), pose(32), share).position.y)
    expect(b / a).toBeCloseTo(2)
    expect(c / b).toBeCloseTo(2)
  })
})
