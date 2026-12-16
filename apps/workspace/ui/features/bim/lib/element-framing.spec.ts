import { describe, expect, it } from 'vitest'

import { lookingDownOnto } from './element-framing'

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
    expect(radius / distance).toBeCloseTo(Math.sin(fov / 2) / 2.5)
  })
})
