// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  EYE_HEIGHT_METRES,
  WALK_METRES_PER_SECOND,
  floorAt,
  headingOf,
  lookedAround,
  standingOn,
  walkFrame,
  walkKeys,
  walked,
  walksWith,
  type Pose,
} from './walk'

const northward: Pose = { position: { x: 0, y: 1.6, z: 0 }, target: { x: 0, y: 1.6, z: -1 } }

describe('floorAt', () => {
  it('stands on a surface that faces up and not on a wall or a ceiling', () => {
    expect(floorAt({ point: { x: 1, y: 0, z: 2 }, normal: { x: 0, y: 1, z: 0 } })).toEqual({ x: 1, y: 0, z: 2 })
    expect(floorAt({ point: { x: 1, y: 1, z: 2 }, normal: { x: 1, y: 0, z: 0 } })).toBeNull()
    expect(floorAt({ point: { x: 1, y: 3, z: 2 }, normal: { x: 0, y: -1, z: 0 } })).toBeNull()
    expect(floorAt(null)).toBeNull()
  })
})

describe('standingOn', () => {
  it('puts the eye above the floor, looking level the way the camera came', () => {
    const from: Pose = { position: { x: 0, y: 20, z: 20 }, target: { x: 0, y: 0, z: 0 } }
    const pose = standingOn({ x: 0, y: 2.5, z: 5 }, from)
    expect(pose.position).toEqual({ x: 0, y: 2.5 + EYE_HEIGHT_METRES, z: 5 })
    expect(pose.target.y).toBeCloseTo(pose.position.y)
    expect(pose.target.z).toBeLessThan(pose.position.z)
  })

  it('keeps the heading of a camera straight above the floor, taken from its up', () => {
    const above: Pose = { position: { x: 3, y: 30, z: 3 }, target: { x: 3, y: 0, z: 3 } }
    const pose = standingOn({ x: 3, y: 0, z: 3 }, above, { x: 1, y: 0, z: 0 })
    expect(pose.target.x).toBeGreaterThan(pose.position.x)
  })
})

describe('headingOf', () => {
  it('is north when nothing gives it a direction', () => {
    expect(headingOf({ position: { x: 0, y: 5, z: 0 }, target: { x: 0, y: 0, z: 0 } }, { x: 0, y: 1, z: 0 })).toEqual({ x: 0, z: -1 })
  })
})

describe('lookedAround', () => {
  it('turns left when dragged right, as if the scene moved with the pointer', () => {
    const pose = lookedAround(northward, 100, 0)
    expect(pose.position).toEqual(northward.position)
    expect(pose.target.x).toBeLessThan(0)
  })

  it('looks up when dragged down and stops short of straight up', () => {
    const pose = lookedAround(northward, 0, 100_000)
    const dy = pose.target.y - pose.position.y
    expect(dy).toBeGreaterThan(0.9)
    expect(dy).toBeLessThan(1)
  })
})

describe('walked', () => {
  it('moves level along the heading and to its right, keeping the view', () => {
    const pose = walked({ ...northward, target: { x: 0, y: 0.6, z: -1 } }, 2, 1)
    expect(pose.position).toEqual({ x: 1, y: 1.6, z: -2 })
    expect(pose.target).toEqual({ x: 1, y: 0.6, z: -3 })
  })
})

describe('walkKeys', () => {
  it('adds up W A S D and the arrows, cancelling opposite keys', () => {
    expect(walkKeys(['w', 'D'])).toEqual({ forward: 1, right: 1, turn: 0 })
    expect(walkKeys(['ArrowUp', 's'])).toEqual({ forward: 0, right: 0, turn: 0 })
    expect(walkKeys(['ArrowLeft'])).toEqual({ forward: 0, right: 0, turn: 1 })
    expect(walksWith('a')).toBe(true)
    expect(walksWith('f')).toBe(false)
  })
})

describe('walkFrame', () => {
  it('walks at walking pace and no faster on a diagonal', () => {
    const straight = walkFrame(northward, { forward: 1, right: 0, turn: 0 }, 0.05, false)
    const diagonal = walkFrame(northward, { forward: 1, right: 1, turn: 0 }, 0.05, false)
    const distance = (pose: Pose) => Math.hypot(pose.position.x, pose.position.z)
    expect(distance(straight)).toBeCloseTo(WALK_METRES_PER_SECOND * 0.05)
    expect(distance(diagonal)).toBeCloseTo(distance(straight))
  })

  it('does not jump after a stalled frame', () => {
    const pose = walkFrame(northward, { forward: 1, right: 0, turn: 0 }, 5, true)
    expect(Math.abs(pose.position.z)).toBeLessThan(0.5)
  })
})
