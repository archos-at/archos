import { screenRightOf } from './free-span'
import type { Vec3 } from './viewpoint'

export interface FlightPose {
  position: Vec3
  target: Vec3
  up: Vec3
}

/** Starts from rest, spends its speed early and settles softly. */
export const settling = (share: number): number => 1 - (1 - share ** 1.5) ** 3

const between = (from: number, to: number, share: number): number => from + (to - from) * share
const betweenPoints = (from: Vec3, to: Vec3, share: number): Vec3 => ({ x: between(from.x, to.x, share), y: between(from.y, to.y, share), z: between(from.z, to.z, share) })
const reach = ({ position, target }: FlightPose): number => Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)

export function standoffAsLargeAsParallel({ position, target }: Pick<FlightPose, 'position' | 'target'>, halfHeight: number, fovRadians: number): Vec3 {
  const away = Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)
  return away < 1e-6 ? position : betweenPoints(target, position, halfHeight / Math.tan(fovRadians / 2) / away)
}

/** How far a parallel view moves sideways so that its picture stays where it is on a stage that grew to the right. */
export function heldWhileWidening(pose: FlightPose, halfHeight: number, stage: { height: number; before: number; now: number }): Pick<FlightPose, 'position' | 'target'> {
  const metres = ((stage.now - stage.before) * halfHeight) / stage.height
  const { axis, sign } = screenRightOf(pose.position, pose.target, pose.up)
  const moved = (point: Vec3): Vec3 => ({ ...point, [axis]: point[axis] + sign * metres })
  return { position: moved(pose.position), target: moved(pose.target) }
}

export function steppedForLens(pose: FlightPose, halfWidth: number, lensShiftX: number): Pick<FlightPose, 'position' | 'target'> {
  const { position, target, up } = pose
  const ahead = { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z }
  const x = ahead.y * up.z - ahead.z * up.y
  const z = ahead.x * up.y - ahead.y * up.x
  const y = ahead.z * up.x - ahead.x * up.z
  const metres = (-lensShiftX * halfWidth) / (Math.hypot(x, y, z) || 1)
  const moved = (point: Vec3): Vec3 => ({ x: point.x + x * metres, y: point.y + y * metres, z: point.z + z * metres })
  return { position: moved(position), target: moved(target) }
}

/** Things grow or shrink by the same factor in every step, so a far flight does not rush past what is near. */
export function alongFlight(from: FlightPose, to: FlightPose, settled: number): FlightPose {
  const growth = reach(to) / Math.max(1e-6, reach(from))
  const share = settled >= 1 || Math.abs(growth - 1) < 0.01 ? Math.min(1, settled) : (growth ** settled - 1) / (growth - 1)
  const up = betweenPoints(from.up, to.up, share)
  const length = Math.hypot(up.x, up.y, up.z)
  return {
    position: betweenPoints(from.position, to.position, share),
    target: betweenPoints(from.target, to.target, share),
    up: length < 1e-6 ? to.up : { x: up.x / length, y: up.y / length, z: up.z / length },
  }
}
