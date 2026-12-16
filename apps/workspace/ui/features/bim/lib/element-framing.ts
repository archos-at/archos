import type { WorldBox } from '@/lib/annotations/view-frame'

import type { Vec3 } from './viewpoint'

export const PICKED_ELEMENT_PADDING = 2.5
const LOWEST_LOOK_DOWN = (50 * Math.PI) / 180
const STEEPEST_LOOK_DOWN = (85 * Math.PI) / 180

/** A perspective pose that looks down onto the box from at least 50 degrees, keeping the heading, with the box at 1 / padding of the view. */
export function lookingDownOnto(
  box: WorldBox,
  from: { position: Vec3; target: Vec3 },
  fovRadians: number,
  aspect: number,
  padding = PICKED_ELEMENT_PADDING
): { position: Vec3; target: Vec3 } {
  const target = {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  }
  const radius = Math.max(
    0.05,
    Math.hypot(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) / 2
  )
  const look = {
    x: from.target.x - from.position.x,
    y: from.target.y - from.position.y,
    z: from.target.z - from.position.z,
  }
  const level = Math.hypot(look.x, look.z)
  const heading = level > 1e-6 ? { x: look.x / level, z: look.z / level } : { x: 0, z: -1 }
  const down = Math.min(STEEPEST_LOOK_DOWN, Math.max(LOWEST_LOOK_DOWN, Math.atan2(-look.y, level)))
  const halfAngle = Math.min(fovRadians / 2, Math.atan(Math.tan(fovRadians / 2) * aspect))
  const distance = (radius * padding) / Math.sin(halfAngle)
  return {
    position: {
      x: target.x - heading.x * Math.cos(down) * distance,
      y: target.y + Math.sin(down) * distance,
      z: target.z - heading.z * Math.cos(down) * distance,
    },
    target,
  }
}
